import { RULESET, isValidScore, validateNickname } from "../shared/leaderboard-rules.js";

export class LeaderboardState {
  constructor(now = Date.now) {
    this.now = now;
    this.nickname = "";
    this.readVersion = 0;
    this.boardStatus = "unavailable";
    this.board = null;
    this.newRound(null);
  }

  newRound(id) {
    this.roundId = id;
    this.round = null;
    this.view = "game";
    this.returnView = "game";
    this.submitStatus = "idle";
    this.submission = null;
    this.confirmation = null;
    this.error = "";
    this.phase = "idle";
    this.retryAt = 0;
    this.identityBlocked = false;
    this.readVersion++;
  }

  finishRound(score) {
    if (!this.roundId || this.round || !isValidScore(score)) return false;
    this.round = Object.freeze({ id: this.roundId, score, ruleset: RULESET, endedAt: this.now() });
    return true;
  }

  showForm() {
    if (!this.round) return false;
    this.view = this.submitStatus === "success" ? "success" : this.submitStatus === "submitting" ? "submitting" : "nickname";
    return true;
  }

  showBoard() {
    if (this.view !== "leaderboard") this.returnView = this.view;
    this.view = "leaderboard";
  }

  back() {
    this.view = this.view === "leaderboard" ? this.returnView : "game";
    this.readVersion++;
  }

  beginRead() {
    this.boardStatus = "loading";
    return ++this.readVersion;
  }

  finishRead(version, data, status = "ready") {
    if (version !== this.readVersion || this.view !== "leaderboard") return false;
    this.board = data;
    this.boardStatus = data && !data.top10.length ? "empty" : status;
    return true;
  }

  beginSubmission(makeId) {
    if (!this.round || this.submitStatus === "submitting" || this.submitStatus === "success") return null;
    if (this.identityBlocked) { this.error = "浏览器身份已变化，请再玩一局后提交。"; return null; }
    if (this.now() - this.round.endedAt >= 86400000) { this.error = "本局已超过 24 小时，请再玩一局后提交。"; return null; }
    if (this.now() < this.retryAt) return null;
    const result = validateNickname(this.nickname);
    if (!result.valid) { this.error = result.error; return null; }
    this.nickname = result.nickname;
    // Reuse the id after a lost response; changing the payload is a new request.
    if (!this.submission || this.submission.nickname !== this.nickname) {
      this.submission = Object.freeze({
        submission_id: makeId(), ruleset: this.round.ruleset,
        round_score: this.round.score, nickname: this.nickname,
      });
    }
    this.error = "";
    this.submitStatus = "submitting";
    this.phase = "auth";
    this.view = "submitting";
    return this.submission;
  }

  finishSubmission(request, confirmation, error = "") {
    if (this.submission !== request || this.submitStatus !== "submitting") return false;
    this.confirmation = confirmation;
    this.error = error;
    this.submitStatus = confirmation ? "success" : "error";
    const next = confirmation ? "success" : "nickname";
    if (this.view === "submitting") this.view = next;
    else if (this.view === "leaderboard" && this.returnView === "submitting") this.returnView = next;
    // A response must never reopen a form that the player already left.
    return true;
  }

  identityChanged() {
    this.board = null;
    this.readVersion++;
    if (!this.submission) return;
    this.identityBlocked = true;
    this.confirmation = null;
    this.submitStatus = "error";
    this.error = "浏览器身份已变化，本局结果未获确认。请再玩一局后提交。";
    if (["success", "submitting"].includes(this.view)) this.view = "nickname";
    if (["success", "submitting"].includes(this.returnView)) this.returnView = "nickname";
  }
}
