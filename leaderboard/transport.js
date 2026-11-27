import { LeaderboardError, withDeadline } from "./client.js";
import { createAnonymousAuth } from "./auth.js";

const check = signal => { if (signal?.aborted) throw new LeaderboardError("cancelled"); };
const failure = (code, retryAfter = 0) => Object.assign(new LeaderboardError(code), { retryAfter });

async function json(response) {
  if (!response.headers.get("content-type")?.includes("application/json") || !response.body) throw failure("invalid_response");
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 16384) throw failure("invalid_response");
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch { throw failure("invalid_response"); }
  finally { void reader.cancel().catch(() => {}); }
}

export function createCloudTransport(config, {
  fetcher = globalThis.fetch, auth = createAnonymousAuth(config),
  challenge = () => Promise.reject(failure("captcha_unavailable")), now = Date.now,
} = {}) {
  const functionName = config.submitFunction ?? "submit-score";
  if (!/^[a-z][a-z0-9-]{0,62}$/.test(functionName)) throw failure("unavailable");
  const submitPath = `/functions/v1/${functionName}`;
  const owners = new Map();
  let rateUntil = 0;
  async function request(path, body, session, signal) {
    check(signal);
    return withDeadline(async requestSignal => {
      let response;
      try {
        response = await fetcher(config.projectUrl + path, {
          method: "POST", headers: {
            apikey: config.publishableKey, "Content-Type": "application/json",
            ...(session ? { Authorization: `Bearer ${session.token}` } : {}),
          }, body: JSON.stringify(body), signal: requestSignal,
          cache: "no-store", credentials: "omit", redirect: "error",
        });
      } catch { throw failure("network"); }
      if (response.status === 401) throw failure("unauthorized");
      if (!response.ok) {
        const statusCode = ({ 400: "invalid_submission", 403: "forbidden", 409: "submission_conflict", 429: "rate_limited" })[response.status] || "service_unavailable";
        const seconds = Number(response.headers.get("retry-after"));
        const retryAfter = response.status === 429 ? (Number.isInteger(seconds) && seconds > 0 && seconds <= 3600 ? seconds : 60) : 0;
        // Error body is not trusted/displayed; status handles gateway errors too.
        void response.body?.cancel().catch(() => {});
        throw failure(statusCode, retryAfter);
      }
      return json(response);
    }, { signal });
  }

  return {
    get persistent() { return auth.persistent; },
    async getLeaderboard({ signal } = {}) {
      let session, unknown = false;
      try { session = await auth.session({ signal }); }
      catch (error) {
        if (error.code === "cancelled") throw error;
        unknown = true;
      }
      let revision = auth.revision;
      let result;
      try { result = await request("/rest/v1/rpc/get_leaderboard", {}, session, signal); }
      catch (error) {
        if (error.code !== "unauthorized" || !session) throw error;
        try { session = await auth.session({ signal, refresh: true }); }
        catch (refreshError) {
          if (refreshError.code === "cancelled") throw refreshError;
          session = null;
        }
        unknown = !session;
        revision = auth.revision;
        result = await request("/rest/v1/rpc/get_leaderboard", {}, session, signal);
      }
      check(signal);
      if (revision !== auth.revision) throw failure("identity_changed");
      if (!session && result?.me) throw failure("invalid_response");
      if (!session && result?.identity === "unsubmitted" && (unknown || auth.unrecognized)) return { ...result, identity: "unrecognized" };
      return result;
    },
    async submitRound(payload, { signal, onPhase = () => {} } = {}) {
      check(signal);
      if (now() < rateUntil) throw failure("rate_limited", Math.ceil((rateUntil - now()) / 1000));
      const previous = owners.get(payload.submission_id);
      if (previous && now() - previous.time >= 86400000) throw failure("round_expired");
      onPhase("auth");
      let session = await auth.ensureSession({ signal, challenge, onPhase, expectedId: previous?.id });
      check(signal);
      if (previous && session.id !== previous.id) throw failure("identity_changed");
      // Bind before sending: retries after a lost response keep the same owner.
      owners.set(payload.submission_id, { id: session.id, time: previous?.time ?? now() });
      for (const [id, item] of owners) if (now() - item.time >= 86400000 && id !== payload.submission_id) owners.delete(id);
      onPhase("sending");
      try {
        let result;
        try { result = await request(submitPath, payload, session, signal); }
        catch (error) {
          if (error.code !== "unauthorized") throw error;
          const refreshed = await auth.session({ signal, refresh: true });
          if (!refreshed || refreshed.id !== session.id) throw failure("identity_lost");
          session = refreshed;
          result = await request(submitPath, payload, session, signal);
        }
        check(signal);
        if (session.revision !== auth.revision) throw failure("identity_changed");
        return result;
      } catch (error) {
        if (error.code === "rate_limited") rateUntil = now() + error.retryAfter * 1000;
        throw error;
      }
    },
    markSubmitted() { auth.markSubmitted(); },
  };
}
