import test from "node:test";
import assert from "node:assert/strict";
import { MAX_SCORE, RULESET, isValidScore, validateNickname } from "../shared/leaderboard-rules.js";
import { LeaderboardState } from "../leaderboard/state.js";
import { createLeaderboardClient, parseLeaderboard, parseConfirmation, withDeadline } from "../leaderboard/client.js";

const entry = (overrides = {}) => ({ nickname: "小青蛇", score: 3, rank: 1, achieved_at: "2026-11-23T04:00:00Z", ...overrides });
const board = () => ({ top10: [entry()], me: null, identity: "unsubmitted", as_of: "2026-11-23T04:00:00Z" });
const ended = () => { const state = new LeaderboardState(); state.newRound("round-1"); state.finishRound(3); state.nickname = "青蛇"; state.showForm(); return state; };
const confirmation = request => ({ accepted: true, submission_id: request.submission_id, round_score: request.round_score, ruleset: RULESET, improved: true, remote_best: entry({ score: request.round_score }) });

test("score bounds follow the 20×20 three-segment rules, including zero and full board", () => {
  assert.equal(MAX_SCORE, 397);
  for (const score of [0, 1, 397]) assert.equal(isValidScore(score), true);
  for (const score of [-1, .1, 398, "3", NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) assert.equal(isValidScore(score), false);
});

test("nickname validation uses normalized Unicode code points and permits safe text", () => {
  for (const name of ["青蛇", "🐍".repeat(12), "👨‍👩‍👧‍👦", "<img>", "e\u0301", "\u088f", "\u{1fae9}", "\u1c89"]) assert.equal(validateNickname(name).valid, true, name);
  assert.equal(validateNickname("  e\u0301  ").nickname, "é");
  assert.equal(validateNickname("👨‍👩‍👧‍👦").length, 7);
  for (const name of ["", "   ", "🐍".repeat(13), "a\n蛇", "a\u202eb", "\u200d", "\u0301", "\ud800", "\u00ad"]) assert.equal(validateNickname(name).valid, false, JSON.stringify(name));
});

test("each ended round has one immutable score snapshot, cleared by a new game", () => {
  const state = ended();
  assert.equal(state.round.score, 3);
  assert.throws(() => { state.round.score = 20; }, TypeError);
  assert.equal(state.finishRound(20), false);
  state.newRound("round-2");
  assert.equal(state.round, null);
  assert.equal(state.showForm(), false);
  assert.equal(state.finishRound(397), true);
});

test("double submit is ignored and an uncertain retry reuses the same immutable payload", () => {
  const state = ended();
  const request = state.beginSubmission(() => "request-1");
  assert.equal(state.beginSubmission(() => "duplicate"), null);
  assert.equal(request.round_score, 3);
  assert.equal("local_best" in request, false);
  state.finishSubmission(request, null, "timeout");
  assert.equal(state.nickname, "青蛇");
  assert.equal(state.beginSubmission(() => "request-2"), request);
  state.finishSubmission(request, null, "timeout");
  state.nickname = "新昵称";
  assert.equal(state.beginSubmission(() => "request-3").submission_id, "request-3");
});

test("invalid nickname cannot start a submission", () => {
  const state = ended(); state.nickname = " ";
  assert.equal(state.beginSubmission(() => "unused"), null);
  assert.equal(state.submitStatus, "idle");
  assert.ok(state.error);
});

test("late confirmation cannot interrupt a new round", () => {
  const state = ended();
  const request = state.beginSubmission(() => "request-1");
  state.newRound("round-2");
  assert.equal(state.finishSubmission(request, confirmation(request)), false);
  assert.equal(state.view, "game");
  assert.equal(state.confirmation, null);
});

test("confirmation while viewing the board changes the return target without stealing the view", () => {
  const state = ended(); const request = state.beginSubmission(() => "request-1");
  state.showBoard(); state.finishSubmission(request, confirmation(request));
  assert.equal(state.view, "leaderboard"); state.back(); assert.equal(state.view, "success");
});

test("leaving a pending form never automatically reopens it", () => {
  const state = ended(); const request = state.beginSubmission(() => "request-1");
  state.back(); state.finishSubmission(request, confirmation(request));
  assert.equal(state.view, "game"); state.showForm(); assert.equal(state.view, "success");
});

test("out-of-order reads and results after leaving the board are discarded", () => {
  const state = ended(); state.showBoard();
  const first = state.beginRead(); const second = state.beginRead();
  assert.equal(state.finishRead(first, board()), false);
  assert.equal(state.finishRead(second, board()), true);
  const third = state.beginRead(); state.back();
  assert.equal(state.finishRead(third, board()), false);
});

test("board parser distinguishes unknown identity, empty data and a real rank outside Top10", () => {
  assert.equal(parseLeaderboard({ ...board(), top10: [] }).top10.length, 0);
  assert.equal(parseLeaderboard({ ...board(), me: entry({ rank: 11 }), identity: "identified" }).me.rank, 11);
  assert.equal(parseLeaderboard({ ...board(), identity: "unrecognized" }).identity, "unrecognized");
  assert.equal("user_id" in parseLeaderboard({ ...board(), top10: [entry({ user_id: "private" })] }).top10[0], false);
});

test("malformed or inconsistent leaderboard data is rejected rather than turned into an empty board", () => {
  for (const data of [null, {}, { ...board(), top10: "bad" }, { ...board(), top10: [entry({ score: 398 })] },
    { ...board(), top10: [entry({ rank: 2 })] }, { ...board(), me: entry(), identity: "unsubmitted" },
    { ...board(), me: entry({ score: 5 }), identity: "identified" }, { ...board(), as_of: "bad" }]) assert.throws(() => parseLeaderboard(data));
});

test("success requires the matching accepted request; unknown rank stays unknown", () => {
  const request = ended().beginSubmission(() => "request-1");
  const data = confirmation(request);
  assert.equal(parseConfirmation({ ...data, remote_best: entry({ rank: null }) }, request).remote_best.rank, null);
  for (const bad of [{ ...data, accepted: false }, { ...data, submission_id: "other" }, { ...data, round_score: 20 }, { ...data, remote_best: entry({ score: 1 }) }]) assert.throws(() => parseConfirmation(bad, request));
});

test("production ignores injected mock adapters and never calls any transport", async () => {
  let calls = 0;
  const mock = { getLeaderboard: () => { calls++; return board(); }, submitRound: () => { calls++; } };
  const client = createLeaderboardClient({ testMode: false, mock });
  assert.equal(client.available, false);
  await assert.rejects(client.getLeaderboard(), { code: "unavailable" });
  await assert.rejects(client.submitRound({}), { code: "unavailable" });
  assert.equal(calls, 0);
});

test("test-mode client validates fixture responses and makes no real network requests", async () => {
  const request = ended().beginSubmission(() => "request-1");
  const client = createLeaderboardClient({ testMode: true, mock: { getLeaderboard: board, submitRound: confirmation } });
  assert.equal((await client.getLeaderboard()).top10[0].score, 3);
  assert.equal((await client.submitRound(request)).remote_best.score, 3);
  assert.equal(createLeaderboardClient({ testMode: true }).available, false);
});

test("deadline aborts a hung request, while explicit cancellation prevents starting work", async () => {
  let signal;
  await assert.rejects(withDeadline(s => { signal = s; return new Promise(() => {}); }, { timeoutMs: 5 }), { code: "timeout" });
  assert.equal(signal.aborted, true);
  const controller = new AbortController(); controller.abort();
  let called = false;
  await assert.rejects(withDeadline(() => { called = true; }, { signal: controller.signal }), { code: "cancelled" });
  assert.equal(called, false);
});
