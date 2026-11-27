import { LeaderboardState } from "./state.js";
import { createLeaderboardClient } from "./client.js";
import { validateNickname } from "../shared/leaderboard-rules.js";
import { leaderboardConfig } from "./config.js";
import { createCaptcha } from "./captcha.js";

const PUBLIC_BOARD_LIMIT = 5;

const errors = {
  unavailable: "排行榜暂未连接。",
  service_unavailable: "服务暂时不可用，请稍后重试。",
  timeout: "暂未确认提交，请重试。",
  invalid_response: "无法确认提交结果，请稍后重试。",
  captcha_failed: "人机验证未完成，请重试。",
  captcha_timeout: "人机验证超时，请重试。",
  captcha_unavailable: "人机验证暂未配置，本局仍可保留并稍后重试。",
  auth_unavailable: "暂时无法恢复此设备的身份，请检查网络后重试。没有提交成绩。",
  auth_rate_limited: "建立身份的请求过于频繁，请稍后再试。没有提交成绩。",
  identity_lost: "此设备无法恢复原身份。本局未获确认，请再玩一局后自愿提交。",
  identity_changed: "浏览器身份已变化，本局结果未获确认。请再玩一局后提交。",
  unauthorized: "身份验证未通过，请稍后重试；不会自动创建新身份重复提交。",
  forbidden: "当前暂不接受成绩提交，你仍可以继续游玩。",
  invalid_submission: "服务器未接受这次提交，请检查昵称或再玩一局。",
  submission_conflict: "这次提交的信息与此前请求不一致，请再玩一局后提交。",
  round_expired: "本局已超过 24 小时，请再玩一局后提交。",
  cancelled: "已取消等待。昵称与本局成绩仍保留。",
};

export function mountLeaderboard(game, { testMode = false } = {}) {
  const state = new LeaderboardState();
  const ids = ["gameView", "nicknamePanel", "successPanel", "leaderboardPanel", "leaderboardButton", "leaveNameButton",
    "heroButton", "heroLabel", "nicknameForm", "nicknameInput", "nicknameCount", "nicknameError", "submissionScore",
    "submitScoreButton", "submissionNotice", "skipNicknameButton", "successTitle", "successNickname", "successScore",
    "successRank", "successDetail", "successLeaderboardButton", "successReplayButton", "leaderboardBack", "leaderboardTitle",
    "leaderboardStatus", "leaderboardStatusTitle", "leaderboardStatusText", "retryLeaderboardButton", "leaderboardData",
    "leaderboardPodium", "leaderboardRows", "leaderboardListHeader", "leaderboardMe", "leaderboardUpdated", "leaderboardReplayButton"];
  const ui = Object.fromEntries(ids.map(id => [id, document.getElementById(id)]));
  const client = createLeaderboardClient({
    testMode, mock: testMode ? window.__leaderboardMock : null,
    challenge: createCaptcha(document.getElementById("captchaBox"), leaderboardConfig.turnstileSiteKey),
    onIdentityChange: () => queueMicrotask(() => {
      readController?.abort();
      submitController?.abort();
      state.identityChanged();
      render();
      if (state.view === "leaderboard") void loadBoard();
    }),
  });
  const footer = document.querySelector(".game-footer");
  const hint = document.querySelector(".board-hint");
  const shell = document.querySelector(".game-shell");
  let returnFocus = ui.leaderboardButton;
  let readController;
  let submitController;
  let composing = false;
  let retryTimer;

  state.newRound(game.current().roundId);
  if (game.current().endedRound) state.finishRound(game.current().endedRound.score);
  document.querySelectorAll("[data-simulation]").forEach(el => { el.hidden = !client.simulated; });

  function focus(element) {
    if (!element || element.disabled || element.closest("[hidden], [inert]")) return;
    element.focus({ preventScroll: true });
    const rect = element.getBoundingClientRect();
    if (rect.top < 0 || rect.bottom > innerHeight) element.scrollIntoView({ block: "nearest", behavior: "instant" });
  }

  function renderBoard() {
    const loading = state.boardStatus === "loading";
    ui.leaderboardPanel.setAttribute("aria-busy", String(loading));
    const ready = state.boardStatus === "ready";
    ui.leaderboardData.hidden = !ready;
    ui.leaderboardStatus.hidden = ready;
    ui.retryLeaderboardButton.hidden = !["error", "unavailable"].includes(state.boardStatus);
    const messages = {
      loading: ["正在读取排行榜", "稍等一下，返回游戏不必等待加载。"],
      empty: ["排行榜还空着", "第一条留下名字的蛇，也许就是你。玩完一局后，可以自愿公开昵称和成绩。"],
      error: ["暂时无法读取排行榜", "请稍后重新加载。你仍可以返回游戏，继续游玩。"],
      unavailable: ["排行榜暂未连接", "游戏照常可玩，本机最佳仍保留在此浏览器。"],
    };
    if (!ready) {
      const [title, description] = messages[state.boardStatus];
      ui.leaderboardStatusTitle.textContent = title;
      ui.leaderboardStatusText.textContent = description;
    }
    ui.leaderboardPodium.replaceChildren();
    ui.leaderboardRows.replaceChildren();
    const data = state.board;
    if (ready) {
      const entries = data.top10.slice(0, PUBLIC_BOARD_LIMIT);
      for (const entry of entries) {
        const row = document.createElement("li");
        if (data.me?.rank === entry.rank) row.className = "is-mine";
        for (const [className, text] of [["rank-position", `#${String(entry.rank).padStart(2, "0")}`], ["rank-name", entry.nickname], ["rank-points", `${entry.score}`]]) {
          const span = document.createElement("span");
          span.className = className;
          span.textContent = text;
          if (className === "rank-name") span.title = entry.nickname;
          row.append(span);
        }
        (entry.rank <= 3 ? ui.leaderboardPodium : ui.leaderboardRows).append(row);
      }
      ui.leaderboardListHeader.hidden = entries.length <= 3;
      ui.leaderboardRows.hidden = entries.length <= 3;
    }
    ui.leaderboardMe.hidden = !data || !["ready", "empty"].includes(state.boardStatus);
    if (!ui.leaderboardMe.hidden) {
      ui.leaderboardMe.textContent = data.me
        ? `我的排名 · 第 ${data.me.rank} 名 · ${data.me.nickname} · 云端最高 ${data.me.score} 分`
        : data.identity === "unrecognized" ? "此设备无法识别此前提交；换设备或清理浏览器记录后，可能成为新的参与者。" : "尚未提交成绩 · 游玩后可以自愿留名";
    }
    ui.leaderboardUpdated.textContent = data && ["ready", "empty"].includes(state.boardStatus)
      ? `更新于 ${new Date(data.as_of).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })} · 昵称与成绩公开`
      : "昵称与成绩公开展示";
    ui.leaderboardBack.textContent = ["nickname", "submitting"].includes(state.returnView) ? "返回留名" : state.returnView === "success" ? "返回结果" : "返回游戏";
  }

  function render() {
    const view = state.view;
    shell.dataset.view = view;
    const visibility = { gameView: view === "game", nicknamePanel: ["nickname", "submitting"].includes(view), successPanel: view === "success", leaderboardPanel: view === "leaderboard" };
    for (const [id, visible] of Object.entries(visibility)) { ui[id].hidden = !visible; ui[id].inert = !visible; }
    ui.leaderboardButton.setAttribute("aria-expanded", String(view === "leaderboard"));
    const canSubmit = game.current().status === "over" && Boolean(state.round);
    ui.leaveNameButton.hidden = !canSubmit;
    ui.leaveNameButton.textContent = state.submitStatus === "success" ? "查看提交结果" : "留下昵称（自愿）";
    footer.classList.toggle("has-submission", canSubmit);
    hint.hidden = canSubmit;
    const labels = { idle: "开始游戏", playing: "暂停游戏", paused: "继续游戏", over: "再来一局" };
    ui.heroLabel.textContent = view === "leaderboard" ? ui.leaderboardBack.textContent : view === "game" ? labels[game.current().status] : "再来一局";
    ui.heroButton.setAttribute("aria-controls", view === "game" ? "gameCanvas" : view === "leaderboard" ? "leaderboardPanel" : view === "success" ? "successPanel" : "nicknamePanel");
    ui.heroButton.dataset.state = view === "game" ? game.current().status : view;
    ui.heroButton.lastElementChild.textContent = view === "game" && game.current().status === "playing" ? "Ⅱ" : "→";
    if (visibility.nicknamePanel) {
      ui.submissionScore.textContent = `${state.round.score} 分`;
      if (ui.nicknameInput.value !== state.nickname && !composing) ui.nicknameInput.value = state.nickname;
      const validation = validateNickname(state.nickname);
      ui.nicknameCount.textContent = `${validation.length} / 12`;
      const busy = state.submitStatus === "submitting";
      const retrySeconds = Math.max(0, Math.ceil((state.retryAt - Date.now()) / 1000));
      ui.nicknameForm.setAttribute("aria-busy", String(busy));
      ui.nicknameInput.disabled = busy;
      ui.nicknameInput.setAttribute("aria-invalid", String(Boolean(state.error) && !validation.valid));
      ui.nicknameError.hidden = !state.error;
      ui.nicknameError.textContent = state.error;
      ui.submitScoreButton.disabled = busy || !client.available || retrySeconds > 0;
      ui.submitScoreButton.textContent = busy ? state.phase === "captcha" ? "请完成人机验证" : state.phase === "auth" ? "正在确认身份…" : "正在提交…" : retrySeconds ? `${retrySeconds} 秒后可重试` : state.submitStatus === "error" ? "重试确认" : "提交成绩";
      let notice = "只公开昵称和本局成绩。";
      if (!client.available) notice = errors.unavailable;
      if (busy) notice = state.phase === "sending" ? "返回后，提交可能仍会完成。" : "";
      if (ui.submissionNotice.textContent !== notice) ui.submissionNotice.textContent = notice;
      ui.skipNicknameButton.textContent = busy ? "返回结算" : "暂不提交";
    }
    if (view === "success") {
      const best = state.confirmation.remote_best;
      ui.successNickname.textContent = best.nickname;
      ui.successScore.textContent = `本局 ${state.round.score} 分 · 云端最高 ${best.score} 分`;
      ui.successRank.hidden = best.rank === null;
      ui.successRank.textContent = best.rank === null ? "" : `#${String(best.rank).padStart(2, "0")}`;
      ui.successDetail.textContent = state.confirmation.improved ? "已更新云端最高分。排名会随其他玩家提交而变化。" : "本局已确认，仍保留此前的最高分与关联昵称。";
      if (best.rank === null) ui.successDetail.textContent += " 名次暂未取得，可稍后查看排行榜。";
      if (state.confirmation.sessionOnly) ui.successDetail.textContent += " 此浏览器无法保存身份，刷新后可能无法识别这次提交。";
    }
    if (view === "leaderboard") {
      renderBoard();
      ui.heroLabel.textContent = ui.leaderboardBack.textContent;
    }
  }

  async function loadBoard() {
    readController?.abort();
    const controller = readController = new AbortController();
    const version = state.beginRead();
    render();
    try {
      const data = await client.getLeaderboard({ signal: controller.signal });
      if (state.finishRead(version, data)) render();
    } catch (error) {
      if (state.finishRead(version, null, error.code === "unavailable" ? "unavailable" : "error")) render();
    }
  }

  function openBoard(event) {
    if (state.view === "leaderboard") { back(); return; }
    // WebKit does not necessarily focus buttons on pointer activation.
    returnFocus = event?.currentTarget || document.activeElement;
    game.pauseForBoard();
    if (state.submitStatus === "submitting" && state.phase !== "sending") submitController?.abort();
    state.showBoard();
    render();
    focus(ui.leaderboardTitle);
    void loadBoard();
  }

  function openForm() {
    if (!state.showForm()) return;
    game.cancelFocus();
    render();
    focus(state.view === "success" ? ui.successTitle : state.view === "submitting" ? ui.skipNicknameButton : ui.nicknameInput);
  }

  function back() {
    const fromBoard = state.view === "leaderboard";
    readController?.abort();
    if (state.submitStatus === "submitting" && state.phase !== "sending") submitController?.abort();
    state.back();
    game.cancelFocus();
    render();
    if (state.view === "game") game.redraw();
    if (state.view === "nickname") focus(ui.nicknameInput);
    else if (state.view === "submitting") focus(ui.skipNicknameButton);
    else if (state.view === "success") focus(ui.successTitle);
    else focus(fromBoard ? returnFocus : ui.leaveNameButton);
  }

  async function submit(event) {
    event.preventDefault();
    if (composing || !client.available || state.view !== "nickname") return;
    state.nickname = ui.nicknameInput.value;
    const request = state.beginSubmission(() => crypto.randomUUID());
    render();
    if (!request) { focus(ui.nicknameInput); return; }
    const controller = submitController = new AbortController();
    focus(ui.skipNicknameButton);
    try {
      const confirmation = await client.submitRound(request, { signal: controller.signal, onPhase: phase => {
        if (state.submission !== request || controller.signal.aborted) return;
        state.phase = phase; render();
      } });
      if (!state.finishSubmission(request, confirmation)) return;
      render();
      if (state.view === "success") focus(ui.successTitle);
    } catch (error) {
      const message = error.code === "rate_limited" ? "提交过于频繁，请稍后重试。" : errors[error.code] || "暂未确认提交，请检查网络后重试。";
      if (!state.finishSubmission(request, null, message)) return;
      if (error.code === "rate_limited") {
        state.retryAt = Date.now() + error.retryAfter * 1000;
        clearInterval(retryTimer);
        retryTimer = setInterval(() => {
          if (Date.now() >= state.retryAt) clearInterval(retryTimer);
          render();
        }, 1000);
      }
      render();
      if (state.view === "nickname") focus(ui.nicknameInput);
    }
  }

  ui.leaderboardButton.addEventListener("click", openBoard);
  ui.leaveNameButton.addEventListener("click", openForm);
  ui.leaderboardBack.addEventListener("click", back);
  ui.skipNicknameButton.addEventListener("click", back);
  ui.retryLeaderboardButton.addEventListener("click", () => { void loadBoard(); });
  ui.successLeaderboardButton.addEventListener("click", openBoard);
  for (const button of [ui.successReplayButton, ui.leaderboardReplayButton]) button.addEventListener("click", game.begin);
  ui.nicknameForm.addEventListener("submit", submit);
  ui.nicknameInput.addEventListener("compositionstart", () => { composing = true; });
  ui.nicknameInput.addEventListener("compositionend", () => { composing = false; state.nickname = ui.nicknameInput.value; render(); });
  ui.nicknameInput.addEventListener("input", () => {
    state.nickname = ui.nicknameInput.value;
    state.error = "";
    if (!composing) render();
  });
  ui.nicknameForm.addEventListener("keydown", event => {
    if (event.key === "Enter" && (composing || event.isComposing || event.repeat)) event.preventDefault();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !composing && !event.isComposing && state.view !== "game") {
      event.preventDefault();
      back();
    }
  });
  ui.leaderboardButton.hidden = false;
  render();

  return {
    render,
    isGameView: () => state.view === "game",
    newRound(id) {
      clearInterval(retryTimer);
      readController?.abort();
      submitController?.abort();
      state.newRound(id);
      render();
      game.redraw();
    },
    finishRound(score) { state.finishRound(score); render(); },
    handlePrimary() {
      if (state.view === "game") return false;
      if (state.view === "leaderboard") back();
      else game.begin();
      return true;
    },
  };
}
