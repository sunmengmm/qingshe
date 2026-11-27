import { RULESET, isValidScore, validateNickname } from "../shared/leaderboard-rules.js";
import { leaderboardConfig, isConfigured } from "./config.js";

export class LeaderboardError extends Error {
  constructor(code) { super(code); this.code = code; }
}

const invalid = () => { throw new LeaderboardError("invalid_response"); };
const validTime = value => typeof value === "string" && Number.isFinite(Date.parse(value));
const validRank = rank => Number.isSafeInteger(rank) && rank > 0;

function parseEntry(value, allowUnknownRank = false) {
  if (!value || !isValidScore(value.score) ||
      !(validRank(value.rank) || (allowUnknownRank && value.rank === null)) ||
      !validTime(value.achieved_at)) return invalid();
  const name = validateNickname(value.nickname);
  if (!name.valid || name.nickname !== value.nickname) return invalid();
  return { nickname: name.nickname, score: value.score, rank: value.rank, achieved_at: value.achieved_at };
}

export function parseLeaderboard(value) {
  if (!value || !Array.isArray(value.top10) || value.top10.length > 10 || !validTime(value.as_of) ||
      !["unsubmitted", "unrecognized", "identified"].includes(value.identity)) return invalid();
  const top10 = value.top10.map(entry => parseEntry(entry));
  if (top10.some((entry, index) => entry.rank !== index + 1 || (index > 0 && entry.score > top10[index - 1].score))) return invalid();
  const me = value.me === null ? null : parseEntry(value.me);
  if ((value.identity === "identified") !== Boolean(me)) return invalid();
  if (me && me.rank <= 10) {
    const entry = top10[me.rank - 1];
    if (!entry || entry.score !== me.score || entry.nickname !== me.nickname || entry.achieved_at !== me.achieved_at) return invalid();
  }
  return { top10, me, identity: value.identity, as_of: value.as_of };
}

export function parseConfirmation(value, request) {
  if (!value || value.accepted !== true || value.submission_id !== request.submission_id ||
      value.ruleset !== RULESET || value.round_score !== request.round_score || typeof value.improved !== "boolean") return invalid();
  const remoteBest = parseEntry(value.remote_best, true);
  if (remoteBest.score < request.round_score || (value.improved && remoteBest.score !== request.round_score)) return invalid();
  return { accepted: true, improved: value.improved, remote_best: remoteBest };
}

export async function withDeadline(operation, { signal, timeoutMs = 8000 } = {}) {
  const controller = new AbortController();
  let timer;
  let cancel;
  const interruption = new Promise((_, reject) => {
    cancel = () => { controller.abort(); reject(new LeaderboardError("cancelled")); };
    if (signal?.aborted) cancel();
    else signal?.addEventListener("abort", cancel, { once: true });
    timer = setTimeout(() => { controller.abort(); reject(new LeaderboardError("timeout")); }, timeoutMs);
  });
  try {
    return await Promise.race([interruption, Promise.resolve().then(() => {
      if (controller.signal.aborted) throw new LeaderboardError("cancelled");
      return operation(controller.signal);
    })]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}

export function createLeaderboardClient({ testMode = false, mock = null, config = leaderboardConfig, challenge, onIdentityChange } = {}) {
  // E2E mode is an absolute boundary: even configured builds cannot contact cloud.
  const adapter = testMode && typeof mock?.getLeaderboard === "function" && typeof mock?.submitRound === "function" ? mock : null;
  const cloudEnabled = !testMode && isConfigured(config);
  let cloudPromise;
  const cloud = () => cloudPromise ||= Promise.all([import("./transport.js"), import("./auth.js")]).then(([transport, auth]) =>
    transport.createCloudTransport(config, { challenge, auth: auth.createAnonymousAuth(config, { onIdentityChange }) }));
  const unavailable = () => Promise.reject(new LeaderboardError("unavailable"));
  return Object.freeze({
    available: Boolean(adapter) || cloudEnabled,
    simulated: Boolean(adapter),
    getLeaderboard: adapter ? async options => parseLeaderboard(await withDeadline(signal => adapter.getLeaderboard({ signal }), options))
      : cloudEnabled ? async options => parseLeaderboard(await (await cloud()).getLeaderboard(options)) : unavailable,
    submitRound: adapter ? async (request, options) => {
      options?.onPhase?.("sending");
      return parseConfirmation(await withDeadline(signal => adapter.submitRound(request, { signal }), options), request);
    }
      : cloudEnabled ? async (request, options) => {
        const api = await cloud();
        const result = parseConfirmation(await api.submitRound(request, options), request);
        api.markSubmitted();
        return { ...result, sessionOnly: !api.persistent };
      } : unavailable,
  });
}
