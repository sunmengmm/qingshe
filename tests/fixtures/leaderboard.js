// Test-runner injection only: this file is never imported by the application.
export function installLeaderboardMock(options = {}) {
  const time = "2026-11-23T04:00:00.000Z";
  const scores = [86, 73, 61, 49, 44, 38, 31, 24, 16, 12];
  const initial = scores.map((score, index) => ({ nickname: `测试玩家${index + 1}`, score, achieved_at: time }));
  let mine = null;
  const receipts = new Map();
  const control = window.__mockControl = {
    readMode: options.readMode || "ready",
    submitMode: options.submitMode || "success",
    calls: { reads: 0, submissions: [] },
    pendingReads: [], pendingSubmissions: [],
  };
  function board() {
    const entries = [...initial.slice(0, options.count ?? 10), ...(mine ? [mine] : [])]
      .sort((a, b) => b.score - a.score || a.achieved_at.localeCompare(b.achieved_at))
      .map((entry, index) => ({ ...entry, rank: index + 1 }));
    const me = mine ? entries.find(entry => entry.nickname === mine.nickname && entry.achieved_at === mine.achieved_at) : null;
    if (options.htmlName && entries[0]) entries[0].nickname = options.htmlName;
    return { top10: entries.slice(0, 10), me, identity: me ? "identified" : options.identity || "unsubmitted", as_of: time };
  }
  function confirm(request) {
    if (receipts.has(request.submission_id)) return receipts.get(request.submission_id);
    const previous = mine?.score ?? options.remoteBestScore ?? -1;
    const improved = request.round_score > previous;
    mine = { nickname: improved ? request.nickname : mine?.nickname || "此前昵称", score: Math.max(previous, request.round_score), achieved_at: "2026-11-23T04:01:00.000Z" };
    const remote = board().me;
    const response = { accepted: true, submission_id: request.submission_id, ruleset: request.ruleset, round_score: request.round_score, improved, remote_best: { ...remote, rank: options.unknownRank ? null : remote.rank } };
    receipts.set(request.submission_id, response);
    return response;
  }
  control.resolveRead = () => control.pendingReads.shift()?.(board());
  control.resolveSubmission = () => { const item = control.pendingSubmissions.shift(); if (item) item.resolve(confirm(item.request)); };
  control.rejectSubmission = () => control.pendingSubmissions.shift()?.reject(new Error("Test network error"));
  window.__leaderboardMock = {
    async getLeaderboard() {
      control.calls.reads++;
      if (control.readMode === "pending") return new Promise(resolve => control.pendingReads.push(resolve));
      if (control.readMode === "error") throw new Error("Test network error");
      if (control.readMode === "malformed") return { top10: "bad-data" };
      if (control.readMode === "empty") return { top10: [], me: null, identity: "unsubmitted", as_of: time };
      return board();
    },
    async submitRound(request) {
      control.calls.submissions.push({ ...request });
      if (control.submitMode === "pending") return new Promise((resolve, reject) => control.pendingSubmissions.push({ request, resolve, reject }));
      if (control.submitMode === "error") throw new Error("Test network error");
      if (control.submitMode === "malformed") return { accepted: true };
      return confirm(request);
    },
  };
}
