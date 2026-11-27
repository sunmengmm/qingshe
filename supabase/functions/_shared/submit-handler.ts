import { RULESET, isValidScore, validateNickname } from "../../../shared/leaderboard-rules.js";

export type Config = {
  url: string;
  publishableKey: string;
  secretKey: string;
  allowedOrigins: string[];
  timeoutMs?: number;
};
type Payload = { submission_id: string; ruleset: string; round_score: number; nickname: string };
type Fetcher = (input: string, init: RequestInit) => Promise<Response>;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const jwt = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const MAX_BYTES = 2048;

class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfter?: number;
  constructor(status: number, code: string, retryAfter?: number) {
    super(code); this.status = status; this.code = code; this.retryAfter = retryAfter;
  }
}

// A hard deadline also handles test transports/streams that ignore AbortSignal.
async function bounded<T>(operation: (signal: AbortSignal) => Promise<T>, ms: number): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      new Promise<never>((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new HttpError(503, "unavailable")); }, ms); }),
      Promise.resolve().then(() => operation(controller.signal)),
    ]);
  } finally { clearTimeout(timer); }
}

async function readPayload(request: Request): Promise<Payload> {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") throw new HttpError(415, "unsupported_media_type");
  const declared = request.headers.get("content-length");
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > MAX_BYTES)) throw new HttpError(413, "payload_too_large");
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, "invalid_payload");
  let text = "", size = 0;
  try {
    await bounded(async () => {
      const decoder = new TextDecoder("utf-8", { fatal: true });
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_BYTES) throw new HttpError(413, "payload_too_large");
        text += decoder.decode(value, { stream: true });
      }
      text += decoder.decode();
    }, 1000);
  } catch (error) {
    void reader.cancel().catch(() => {});
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, "invalid_payload");
  }
  let value;
  try { value = JSON.parse(text); } catch { throw new HttpError(400, "invalid_payload"); }
  const fields = ["submission_id", "ruleset", "round_score", "nickname"];
  if (!value || Array.isArray(value) || typeof value !== "object" || Object.keys(value).length !== fields.length ||
      !Object.keys(value).every(key => fields.includes(key))) throw new HttpError(400, "invalid_payload");
  if (typeof value.submission_id !== "string" || !uuid.test(value.submission_id) || value.ruleset !== RULESET || !isValidScore(value.round_score)) throw new HttpError(400, "invalid_payload");
  const name = validateNickname(value.nickname);
  if (!name.valid) throw new HttpError(400, "invalid_nickname");
  return { submission_id: value.submission_id.toLowerCase(), ruleset: RULESET, round_score: value.round_score, nickname: name.nickname };
}

function entry(value: unknown): Record<string, unknown> {
  const row = value as Record<string, unknown> | null;
  const name = validateNickname(row?.nickname);
  if (!row || !name.valid || name.nickname !== row.nickname || !isValidScore(row.score) ||
      !(row.rank === null || (Number.isSafeInteger(row.rank) && Number(row.rank) > 0)) ||
      typeof row.achieved_at !== "string" || !Number.isFinite(Date.parse(row.achieved_at))) throw new HttpError(503, "unavailable");
  return { nickname: row.nickname, score: row.score, rank: row.rank, achieved_at: row.achieved_at };
}

export function createSubmitHandler(config: Config, transport: Fetcher = fetch) {
  // Only operator configuration controls destinations/credentials, never a request field.
  const base = new URL(config.url);
  if (base.username || base.password || base.search || base.hash || base.pathname !== "/" ||
      !(base.protocol === "https:" || (base.protocol === "http:" && ["localhost", "127.0.0.1", "kong"].includes(base.hostname))) ||
      !config.publishableKey || !config.secretKey || config.publishableKey === config.secretKey ||
      !Array.isArray(config.allowedOrigins) || !config.allowedOrigins.length ||
      config.allowedOrigins.some(origin => origin === "null" || new URL(origin).origin !== origin)) throw new Error("Invalid server configuration");
  const originSet = new Set(config.allowedOrigins);
  const timeout = config.timeoutMs ?? 3000;
  async function upstream(path: string, init: RequestInit) {
    return await bounded(async signal => {
      const response = await transport(`${base.origin}${path}`, { ...init, signal, redirect: "error" });
      let data: unknown;
      try { data = await response.json(); } catch { throw new HttpError(503, "unavailable"); }
      return { response, data: data as Record<string, unknown> };
    }, timeout);
  }
  return async (request: Request): Promise<Response> => {
    const origin = request.headers.get("origin");
    const headers = new Headers({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Vary": "Origin" });
    const send = (body: unknown, status: number) => new Response(body === null ? null : JSON.stringify(body), { status, headers });
    try {
      if (origin && !originSet.has(origin)) throw new HttpError(403, "origin_not_allowed");
      if (origin) headers.set("Access-Control-Allow-Origin", origin);
      headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
      headers.set("Access-Control-Allow-Headers", "authorization, apikey, content-type, x-client-info");
      headers.set("Access-Control-Expose-Headers", "Retry-After");
      if (request.method === "OPTIONS") return send(null, 204);
      if (request.method !== "POST") { headers.set("Allow", "POST, OPTIONS"); throw new HttpError(405, "method_not_allowed"); }
      const authorization = request.headers.get("authorization") || "";
      const match = /^Bearer ([^\s]+)$/i.exec(authorization);
      if (!match || !jwt.test(match[1])) throw new HttpError(401, "unauthorized");
      const payload = await readPayload(request);
      // Auth's /user endpoint validates this project's user JWT, including expiry.
      // This is not local JWT decoding, nor trust in the platform gateway alone.
      const auth = await upstream("/auth/v1/user", { method: "GET", headers: { apikey: config.publishableKey, Authorization: `Bearer ${match[1]}` } });
      if ([401, 403].includes(auth.response.status)) throw new HttpError(401, "unauthorized");
      if (!auth.response.ok) throw new HttpError(503, "unavailable");
      if (!auth.data || typeof auth.data.id !== "string" || !uuid.test(auth.data.id) || auth.data.role !== "authenticated" || auth.data.aud !== "authenticated") throw new HttpError(401, "unauthorized");
      const adminHeaders: Record<string, string> = { apikey: config.secretKey, "Content-Type": "application/json" };
      // New secret keys use apikey alone; local CLI legacy service JWTs use both.
      if (jwt.test(config.secretKey)) adminHeaders.Authorization = `Bearer ${config.secretKey}`;
      const rpc = await upstream("/rest/v1/rpc/submit_score_internal", {
        method: "POST", headers: adminHeaders,
        body: JSON.stringify({ p_user_id: auth.data.id, p_submission_id: payload.submission_id, p_ruleset: payload.ruleset, p_score: payload.round_score, p_nickname: payload.nickname }),
      });
      if (!rpc.response.ok || !rpc.data) throw new HttpError(503, "unavailable");
      if (rpc.data.ok !== true) {
        const failure = rpc.data.error as Record<string, unknown> | undefined;
        const codes: Record<string, number> = { invalid_payload: 400, invalid_nickname: 400, submission_conflict: 409, rate_limited: 429, unavailable: 503, participant_unavailable: 403 };
        const code = typeof failure?.code === "string" ? failure.code : "unavailable";
        const retry = Number.isSafeInteger(failure?.retry_after) ? Math.max(1, Math.min(3600, Number(failure?.retry_after))) : undefined;
        throw new HttpError(codes[code] || 503, codes[code] ? code : "unavailable", code === "rate_limited" ? retry || 60 : undefined);
      }
      const result = rpc.data.result as Record<string, unknown> | undefined;
      if (!result || result.accepted !== true || result.submission_id !== payload.submission_id || result.ruleset !== RULESET || result.round_score !== payload.round_score || typeof result.improved !== "boolean") throw new HttpError(503, "unavailable");
      const best = entry(result.remote_best);
      if (Number(best.score) < payload.round_score || (result.improved && (best.score !== payload.round_score || best.nickname !== payload.nickname))) throw new HttpError(503, "unavailable");
      // Explicit whitelist: even a faulty backend cannot echo internal IDs/secrets.
      return send({ accepted: true, submission_id: payload.submission_id, ruleset: RULESET, round_score: payload.round_score, improved: result.improved, remote_best: best }, 200);
    } catch (error) {
      const failure = error instanceof HttpError ? error : new HttpError(503, "unavailable");
      if (failure.retryAfter) headers.set("Retry-After", String(failure.retryAfter));
      return send({ error: { code: failure.code } }, failure.status);
    }
  };
}

