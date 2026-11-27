import { test, expect } from "@playwright/test";
import { installLeaderboardMock } from "./fixtures/leaderboard.js";

const observed = new WeakMap();
test("pinned NFC passes official corpus in the real browser", async ({ page }) => {
  await page.goto("/?e2e=1");
  const report = await page.evaluate(async () => {
    const { normalizeNicknameNFC } = await import("/shared/leaderboard-nfc.js");
    const { NFC_CORPUS_GZIP_BASE64 } = await import("/supabase/unicode/nfc-corpus.js");
    const bytes = Uint8Array.from(atob(NFC_CORPUS_GZIP_BASE64), c => c.charCodeAt(0));
    const text = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
    const fromHex = value => String.fromCodePoint(...value.split(" ").map(s => parseInt(s, 16)));
    let checks = 0;
    for (const row of text.split("\n")) {
      const [, a, b, c, d, e] = row.split(";");
      for (const [input, expected] of [[a, b], [b, b], [c, b], [d, d], [e, d]]) {
        if (normalizeNicknameNFC(fromHex(input)) !== fromHex(expected)) throw new Error(`NFC check ${checks}`);
        checks++;
      }
    }
    return { checks };
  });
  expect(report.checks).toBe(95370);
});
test.beforeEach(async ({ page }) => {
  const errors = [], external = [];
  const record = { errors, external, offlineFavicon: false };
  observed.set(page, record);
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (message.type() !== "error") return;
    // Chrome may re-request the existing no-store favicon after going offline.
    // Only that known local resource failure is expected in the offline case.
    if (record.offlineFavicon && message.text() === "Failed to load resource: net::ERR_INTERNET_DISCONNECTED" &&
        new URL(message.location().url).pathname === "/assets/qingshe-logo.svg") return;
    errors.push(message.text());
  });
  page.on("request", request => { if (/^https?:/.test(request.url()) && new URL(request.url()).origin !== new URL(process.env.BASE_URL || "http://127.0.0.1:4173").origin) external.push(request.url()); });
});
test.afterEach(async ({ page }) => {
  expect(observed.get(page).errors).toEqual([]);
  expect(observed.get(page).external, "stage 1 must never contact cloud services").toEqual([]);
});

async function open(page, options = {}, url = "/?e2e=1") {
  await page.addInitScript(installLeaderboardMock, options);
  await page.goto(url);
  await expect(page.locator("#leaderboardButton")).toBeVisible();
}
const snapshot = page => page.evaluate(() => window.__snakeTest.snapshot());
async function endRound(page, score = 3) {
  await page.locator("#heroButton").click();
  await page.evaluate(score => {
    window.__snakeTest.forceScore(score);
    window.__snakeTest.setScenario("wall");
    window.__snakeTest.step();
  }, score);
  await expect(page.locator("#leaveNameButton")).toBeVisible();
}
async function form(page, score = 3) {
  await endRound(page, score);
  await page.locator("#leaveNameButton").click();
  await expect(page.locator("#nicknameInput")).toBeFocused();
}
const submissions = page => page.evaluate(() => window.__mockControl.calls.submissions);
async function checkPanel(page, selector) {
  const metrics = await page.locator(selector).evaluate(panel => ({
    left: panel.getBoundingClientRect().left, right: panel.getBoundingClientRect().right,
    width: innerWidth, scrollWidth: document.documentElement.scrollWidth,
    controls: [...panel.querySelectorAll("button, input")].filter(el => el.checkVisibility()).map(el => ({ id: el.id, height: el.getBoundingClientRect().height, width: el.getBoundingClientRect().width })),
  }));
  expect(metrics.left).toBeGreaterThanOrEqual(0);
  expect(metrics.right).toBeLessThanOrEqual(metrics.width);
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.width);
  for (const control of metrics.controls) {
    expect(control.height, control.id).toBeGreaterThanOrEqual(44);
    expect(control.width, control.id).toBeGreaterThanOrEqual(44);
  }
}

test("normal page ignores injected mock data and works offline without configuration", async ({ page, context }) => {
  await open(page, {}, "/");
  expect(await page.evaluate(() => window.__snakeTest)).toBeUndefined();
  // Finish loading local images and favicon before simulating a lost network.
  await page.waitForLoadState("networkidle");
  observed.get(page).offlineFavicon = true;
  await context.setOffline(true);
  await page.locator("#leaderboardButton").click();
  await expect(page.locator("#leaderboardStatusTitle")).toHaveText("排行榜暂未连接");
  await expect(page.locator("#leaderboardPodium li")).toHaveCount(0);
  await expect(page.locator("[data-simulation]:visible")).toHaveCount(0);
  await page.locator("#leaderboardBack").click();
  await page.locator("#heroButton").click();
  await expect(page.locator("#gameStatus")).toHaveText("游走中");
  await page.locator("#heroButton").click();
  await expect(page.locator("#gameStatus")).toHaveText("已暂停");
  expect(await page.evaluate(() => window.__mockControl.calls)).toEqual({ reads: 0, submissions: [] });
});

test("a normal real timer stays paused through reading and returning from the board", async ({ page }) => {
  await page.clock.install();
  await open(page, {}, "/");
  await page.locator("#heroButton").click();
  await page.clock.runFor(230);
  await page.locator("#leaderboardButton").click();
  await page.clock.runFor(6000);
  await expect(page.locator("#leaderboardTitle")).toBeFocused();
  await page.locator("#leaderboardBack").click();
  await page.locator("body").evaluate(el => { el.tabIndex = -1; el.focus(); });
  await page.keyboard.press("Space"); await page.keyboard.press("Enter");
  await page.clock.runFor(5000);
  await expect(page.locator("#gameStatus")).toHaveText("已暂停");
  await page.locator("#heroButton").click();
  await page.clock.runFor(2500);
  await expect(page.locator("#gameOverlay")).toHaveAttribute("data-state", "over");
});

test("opening the board preserves the snake, cancels pending focus, and requires explicit resume", async ({ page }) => {
  await open(page, { readMode: "pending" });
  await page.locator("#heroButton").click();
  const before = await snapshot(page);
  await page.locator("#leaderboardButton").click();
  await expect(page.locator("#leaderboardTitle")).toBeFocused();
  await page.keyboard.press("KeyW"); await page.keyboard.press("Space"); await page.keyboard.press("Enter");
  await page.evaluate(() => window.__snakeTest.step());
  expect((await snapshot(page)).snake).toEqual(before.snake);
  expect((await snapshot(page)).queuedDirections).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(page.locator("#leaderboardButton")).toBeFocused();
  await page.locator("#gameCanvas").focus();
  await page.keyboard.press("Space"); await page.keyboard.press("Enter");
  expect((await snapshot(page)).status).toBe("paused");
  await page.locator("#heroButton").focus(); await page.keyboard.press("Enter");
  expect((await snapshot(page)).status).toBe("playing");
  await page.evaluate(() => window.__mockControl.resolveRead());
  await expect(page.locator("#leaderboardPanel")).toBeHidden();
});

test("submission captures the ended score instead of local best; skipping never submits", async ({ page }) => {
  await open(page);
  await page.evaluate(() => localStorage.setItem("qingshe-best", "20")); await page.reload();
  await expect(page.locator("#leaderboardButton")).toBeVisible();
  await form(page, 3);
  await expect(page.locator("#submissionScore")).toHaveText("3 分");
  await page.locator("#nicknameInput").fill("青蛇");
  await page.locator("#skipNicknameButton").click();
  expect(await submissions(page)).toEqual([]);
  await page.locator("#leaveNameButton").click();
  await expect(page.locator("#nicknameInput")).toHaveValue("青蛇");
  await page.locator("#submitScoreButton").click();
  await expect(page.locator("#successPanel")).toBeVisible();
  const [request] = await submissions(page);
  expect(request).toMatchObject({ nickname: "青蛇", round_score: 3, ruleset: "classic-20-v1" });
  expect(request).not.toHaveProperty("local_best");
  expect(await page.evaluate(() => localStorage.getItem("qingshe-best"))).toBe("20");
});

test("nickname input and IME never activate game shortcuts; form Enter submits once", async ({ page }) => {
  await open(page, { submitMode: "pending" }); await form(page);
  const before = await snapshot(page);
  await page.locator("#nicknameInput").fill("青蛇");
  for (const key of ["w", "a", "s", "d", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"]) await page.keyboard.press(key);
  expect(await snapshot(page)).toEqual(before);
  await page.locator("#nicknameInput").dispatchEvent("compositionstart");
  await page.keyboard.press("Enter");
  expect(await submissions(page)).toEqual([]);
  await page.locator("#nicknameInput").dispatchEvent("compositionend");
  await page.locator("#nicknameInput").fill("青蛇🐍");
  await page.keyboard.press("Enter");
  await expect(page.locator("#submitScoreButton")).toBeDisabled();
  await page.locator("#nicknameForm").dispatchEvent("submit");
  expect(await submissions(page)).toHaveLength(1);
  expect(await snapshot(page)).toEqual(before);
});

test("Unicode nickname validation and untrusted names are safely rendered as text", async ({ page }) => {
  await open(page, { htmlName: "<img>" }); await form(page);
  await page.locator("#nicknameInput").fill("🐍".repeat(13));
  await page.locator("#submitScoreButton").click();
  await expect(page.locator("#nicknameError")).toContainText("1–12");
  expect(await submissions(page)).toEqual([]);
  await page.locator("#nicknameInput").fill("🐍".repeat(12));
  await expect(page.locator("#nicknameCount")).toHaveText("12 / 12");
  await page.locator("#nicknameInput").fill("<img>");
  await page.locator("#submitScoreButton").click();
  await expect(page.locator("#successNickname")).toHaveText("<img>");
  await expect(page.locator("#successPanel img")).toHaveCount(0);
  await page.locator("#successLeaderboardButton").click();
  await expect(page.locator("#leaderboardPodium li").first()).toContainText("<img>");
  await expect(page.locator("#leaderboardPanel img")).toHaveCount(0);
  await expect(page.locator("#leaderboardMe")).toContainText("第 11 名");
});

test("Unicode 17 nickname works through browser submission and confirmation", async ({ page }) => {
  await open(page);
  await form(page);
  await page.locator("#nicknameInput").fill("\u088f".repeat(13));
  await page.locator("#submitScoreButton").click();
  await expect(page.locator("#nicknameError")).toContainText("1–12");
  expect(await submissions(page)).toHaveLength(0);
  await page.locator("#nicknameInput").fill("\u088f");
  await expect(page.locator("#nicknameCount")).toHaveText("1 / 12");
  await page.locator("#submitScoreButton").click();
  await expect(page.locator("#successNickname")).toHaveText("\u088f");
  expect(await submissions(page)).toHaveLength(1);
  expect((await submissions(page))[0].nickname).toBe("\u088f");
});

test("a failed request preserves nickname and round; retry uses the same submission id", async ({ page }) => {
  await open(page, { submitMode: "error" }); await form(page);
  await page.locator("#nicknameInput").fill("网络小蛇");
  await page.locator("#submitScoreButton").click();
  await expect(page.locator("#nicknameError")).toBeVisible();
  await expect(page.locator("#nicknameInput")).toHaveValue("网络小蛇");
  await expect(page.locator("#submissionScore")).toHaveText("3 分");
  await expect(page.locator("#successPanel")).toBeHidden();
  await page.evaluate(() => { window.__mockControl.submitMode = "success"; });
  await page.locator("#submitScoreButton").click();
  await expect(page.locator("#successPanel")).toBeVisible();
  const requests = await submissions(page);
  expect(requests).toHaveLength(2); expect(requests[0]).toEqual(requests[1]);
});

test("timeout is unconfirmed and a late response after replay cannot reopen the old result", async ({ page }) => {
  await page.clock.install();
  await open(page, { submitMode: "pending" }); await form(page);
  await page.locator("#nicknameInput").fill("等待小蛇");
  await page.locator("#submitScoreButton").click();
  await page.clock.runFor(8100);
  await expect(page.locator("#nicknameError")).toContainText("暂未确认");
  await page.locator("#submitScoreButton").click();
  expect(await submissions(page)).toHaveLength(2);
  await page.locator("#heroButton").click();
  const fresh = await snapshot(page);
  await page.evaluate(() => { window.__mockControl.resolveSubmission(); window.__mockControl.resolveSubmission(); });
  await expect(page.locator("#gameView")).toBeVisible();
  await expect(page.locator("#successPanel")).toBeHidden();
  expect(await snapshot(page)).toEqual(fresh);
  expect(fresh.score).toBe(0);
});

test("success while reading the board is available on return without a view or focus jump", async ({ page }) => {
  await open(page, { submitMode: "pending" }); await form(page);
  await page.locator("#nicknameInput").fill("小青"); await page.locator("#submitScoreButton").click();
  await page.locator("#leaderboardButton").click();
  await page.evaluate(() => window.__mockControl.resolveSubmission());
  await expect(page.locator("#leaderboardPanel")).toBeVisible();
  await expect(page.locator("#leaderboardTitle")).toBeFocused();
  await expect(page.locator("#leaderboardBack")).toHaveText("返回结果");
  await page.locator("#leaderboardBack").click();
  await expect(page.locator("#successTitle")).toBeFocused();
});

test("lower score and unknown rank never become a fabricated new record or placement", async ({ page }) => {
  await open(page, { remoteBestScore: 20, unknownRank: true }); await form(page, 3);
  await page.locator("#nicknameInput").fill("新昵称"); await page.locator("#submitScoreButton").click();
  await expect(page.locator("#successScore")).toHaveText("本局 3 分 · 云端最高 20 分");
  await expect(page.locator("#successNickname")).toHaveText("此前昵称");
  await expect(page.locator("#successRank")).toBeHidden();
  await expect(page.locator("#successDetail")).toContainText("名次暂未取得");
});

test("empty, error, malformed response and ready are distinct and recoverable", async ({ page }) => {
  await open(page, { readMode: "empty" });
  await page.locator("#leaderboardButton").click();
  await expect(page.locator("#leaderboardStatusTitle")).toHaveText("排行榜还空着");
  await expect(page.locator("#leaderboardPodium li")).toHaveCount(0);
  for (const mode of ["error", "malformed"]) {
    await page.locator("#leaderboardBack").click();
    await page.evaluate(mode => { window.__mockControl.readMode = mode; }, mode);
    await page.locator("#leaderboardButton").click();
    await expect(page.locator("#leaderboardStatusTitle")).toHaveText("暂时无法读取排行榜");
  }
  await page.evaluate(() => { window.__mockControl.readMode = "ready"; });
  await page.locator("#retryLeaderboardButton").click();
  await expect(page.locator("#leaderboardRows li")).toHaveCount(2);
  expect(await submissions(page)).toEqual([]);
});

test("the public board shows five entries and still reports a personal rank of six", async ({ page }) => {
  await open(page); await form(page, 42);
  await page.locator("#nicknameInput").fill("小青");
  await page.locator("#submitScoreButton").click();
  await page.locator("#successLeaderboardButton").click();

  await expect(page.locator("#leaderboardData .rank-position")).toHaveText(["#01", "#02", "#03", "#04", "#05"]);
  await expect(page.getByRole("list", { name: "第四至第五名" })).toBeVisible();
  await expect(page.locator("#leaderboardMe")).toHaveText("我的排名 · 第 6 名 · 小青 · 云端最高 42 分");
});

test("malformed acceptance never displays a false success", async ({ page }) => {
  await open(page, { submitMode: "malformed" }); await form(page);
  await page.locator("#nicknameInput").fill("小青"); await page.locator("#submitScoreButton").click();
  await expect(page.locator("#nicknameError")).toContainText("无法确认");
  await expect(page.locator("#successPanel")).toBeHidden();
});

test("full board submits 397 once and zero score can also be submitted", async ({ page }) => {
  await open(page);
  await page.locator("#heroButton").click();
  await page.evaluate(() => { window.__snakeTest.setScenario("full-board"); window.__snakeTest.step(); window.__snakeTest.step(); });
  await page.locator("#leaveNameButton").click();
  await expect(page.locator("#submissionScore")).toHaveText("397 分");
  await page.locator("#nicknameInput").fill("满盘"); await page.locator("#submitScoreButton").click();
  await expect(page.locator("#successPanel")).toBeVisible();
  await page.locator("#successReplayButton").click();
  await page.evaluate(() => { window.__snakeTest.setScenario("wall"); window.__snakeTest.step(); });
  await page.locator("#leaveNameButton").click();
  await page.locator("#submitScoreButton").click();
  await expect(page.locator("#successScore")).toHaveText("本局 0 分 · 云端最高 397 分");
  expect((await submissions(page)).map(request => request.round_score)).toEqual([397, 0]);
});

test("blocked storage keeps game, form and mock confirmation usable", async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.getItem = Storage.prototype.setItem = () => { throw new DOMException("Blocked", "SecurityError"); };
  });
  await open(page); await form(page);
  await page.locator("#nicknameInput").fill("会话小蛇"); await page.locator("#submitScoreButton").click();
  await expect(page.locator("#successPanel")).toBeVisible();
  await page.locator("#heroButton").click();
  expect((await snapshot(page)).status).toBe("playing");
  await expect(page.locator("#storageNote")).toBeVisible();
});

test("e2e=0 also has test isolation and a short board never invents missing players", async ({ page }) => {
  await open(page, { count: 2, identity: "unrecognized" }, "/?e2e=0");
  await page.locator("#leaderboardButton").click();
  await expect(page.locator("#leaderboardPodium li")).toHaveCount(2);
  await expect(page.locator("#leaderboardRows li")).toHaveCount(0);
  await expect(page.locator("#leaderboardMe")).toContainText("此设备无法识别此前提交");
});

test("resize while the canvas is hidden preserves its size and the paused game", async ({ page }) => {
  await open(page); await page.locator("#heroButton").click();
  await page.locator("#leaderboardButton").click();
  await page.setViewportSize({ width: 390, height: 844 });
  const before = await snapshot(page);
  expect(await page.locator("canvas").evaluate(el => el.width)).toBeGreaterThan(0);
  await page.locator("#leaderboardBack").click();
  expect(await snapshot(page)).toEqual(before);
  const bounds = await page.locator("canvas").boundingBox();
  expect(bounds.width).toBeGreaterThan(0);
  expect(bounds.width).toBeCloseTo(bounds.height, 0);
});

for (const [width, height] of [[1366, 768], [1440, 900], [390, 844], [430, 932], [768, 1024], [320, 568], [1001, 900]]) {
  test(`${width}×${height} form, success and the top five stay accessible without horizontal overflow`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page); await form(page);
    await checkPanel(page, "#nicknamePanel");
    await page.locator("#nicknameInput").fill("最长中文昵称测试十二个字");
    await page.locator("#submitScoreButton").click();
    await expect(page.locator("#successPanel")).toBeVisible();
    await checkPanel(page, "#successPanel");
    await page.locator("#successLeaderboardButton").click();
    await expect(page.locator("#leaderboardRows li")).toHaveCount(2);
    await checkPanel(page, "#leaderboardPanel");
    await page.locator("#leaderboardBack").scrollIntoViewIfNeeded();
    await expect(page.locator("#leaderboardBack")).toBeInViewport();
    await page.keyboard.press("Escape");
    await expect(page.locator("#successTitle")).toBeFocused();
  });
}
