import { test, expect } from "@playwright/test";
import { installCloudFixture } from "./fixtures/cloud.js";

async function open(page) {
  await page.goto("/");
  await expect(page.locator("#leaderboardButton")).toBeVisible();
}
async function form(page) {
  await page.locator("#heroButton").click();
  await expect(page.locator("#leaveNameButton")).toBeVisible({ timeout: 10000 });
  await page.locator("#leaveNameButton").click();
  await page.locator("#nicknameInput").fill("联调测试蛇");
}
async function firstSubmission(page) {
  await form(page);
  await page.locator("#submitScoreButton").click();
  await page.getByRole("button", { name: "完成测试验证码" }).click();
}

test("public browsing stays anonymous; explicit CAPTCHA submits only the ended round and survives refresh", async ({ page, context }) => {
  const cloud = await installCloudFixture(context);
  await open(page);
  expect(cloud.signups).toBe(0); expect(cloud.reads).toBe(0); expect(cloud.sdkLoads).toBe(0);
  await page.locator("#leaderboardButton").click();
  await expect(page.locator("#leaderboardStatusTitle")).toHaveText("排行榜还空着");
  expect(cloud.reads).toBe(1); expect(cloud.signups).toBe(0); expect(cloud.challenges).toBe(0); expect(cloud.sdkLoads).toBe(0);
  await page.locator("#leaderboardBack").click();
  await page.evaluate(() => localStorage.setItem("qingshe-best", "200"));
  await firstSubmission(page);
  await expect(page.locator("#successPanel")).toBeVisible();
  expect(cloud.signups).toBe(1); expect(cloud.submissions).toHaveLength(1);
  expect(cloud.submissions[0].round_score).toBe(0); expect(cloud.submissions[0]).not.toHaveProperty("local_best");
  await page.reload(); await expect(page.locator("#leaderboardButton")).toBeVisible();
  expect(cloud.signups).toBe(1);
  await page.locator("#leaderboardButton").click();
  await expect(page.locator("#leaderboardMe")).toContainText("我的排名");
  expect(cloud.signups).toBe(1); expect(cloud.unknown).toEqual([]);
});

test("leaving CAPTCHA cancels before signup and the game remains playable", async ({ page, context }) => {
  const cloud = await installCloudFixture(context);
  await open(page); await form(page); await page.locator("#submitScoreButton").click();
  await expect(page.getByRole("button", { name: "完成测试验证码" })).toBeVisible();
  await page.locator("#skipNicknameButton").click();
  await expect(page.locator("#captchaBox")).toBeHidden();
  expect(cloud.signups).toBe(0); expect(cloud.submissions).toHaveLength(0);
  await page.locator("#heroButton").click(); await expect(page.locator("#gameStatus")).toHaveText("游走中");
});

test("lost confirmation retries the identical payload with one SDK identity", async ({ page, context }) => {
  const cloud = await installCloudFixture(context, { failSubmit: "lost" });
  await open(page); await firstSubmission(page);
  await expect(page.locator("#nicknameError")).toBeVisible();
  await page.locator("#submitScoreButton").click();
  await expect(page.locator("#successPanel")).toBeVisible();
  expect(cloud.submissions).toHaveLength(2); expect(cloud.submissions[0]).toEqual(cloud.submissions[1]);
  expect(cloud.signups).toBe(1); expect(cloud.challenges).toBe(1);
});

test("service unavailable retains the round for a manual retry and never claims configuration is missing", async ({ page, context }) => {
  const cloud = await installCloudFixture(context, { failSubmit: "503" });
  await open(page); await firstSubmission(page);
  await expect(page.locator("#nicknameError")).toContainText("服务暂时不可用");
  await expect(page.locator("#nicknameError")).not.toContainText("暂未连接");
  await expect(page.locator("#successPanel")).toBeHidden();
  await expect(page.locator("#nicknameInput")).toHaveValue("联调测试蛇");
  await expect(page.locator("#submissionScore")).toHaveText("0 分");
  expect(cloud.submissions).toHaveLength(1);
  cloud.failSubmit = "";
  await page.locator("#submitScoreButton").click();
  await expect(page.locator("#successPanel")).toBeVisible();
  expect(cloud.submissions).toHaveLength(2); expect(cloud.submissions[0]).toEqual(cloud.submissions[1]);
  expect(cloud.signups).toBe(1); expect(cloud.challenges).toBe(1);
});

test("real SDK refresh handles one 401 and server Retry-After controls retry UI", async ({ page, context }) => {
  const cloud = await installCloudFixture(context, { failSubmit: "401" });
  await open(page); await firstSubmission(page);
  await expect(page.locator("#successPanel")).toBeVisible();
  expect(cloud.refreshes).toBe(1); expect(cloud.submissions[0]).toEqual(cloud.submissions[1]);
  cloud.failSubmit = "429";
  await page.locator("#successReplayButton").click();
  await expect(page.locator("#leaveNameButton")).toBeVisible({ timeout: 10000 });
  await page.locator("#leaveNameButton").click(); await page.locator("#submitScoreButton").click();
  await expect(page.locator("#nicknameError")).toContainText("过于频繁");
  await expect(page.locator("#submitScoreButton")).toBeDisabled();
  await expect(page.locator("#submitScoreButton")).toBeEnabled({ timeout: 5000 });
  await page.locator("#submitScoreButton").click(); await expect(page.locator("#successPanel")).toBeVisible();
  expect(cloud.signups).toBe(1);
});

test("blocked local storage uses one in-memory identity and explains the limitation", async ({ page, context }) => {
  const cloud = await installCloudFixture(context);
  await page.addInitScript(() => Object.defineProperty(window, "localStorage", { get() { throw new DOMException("blocked", "SecurityError"); } }));
  await open(page); await firstSubmission(page);
  await expect(page.locator("#successPanel")).toBeVisible();
  await expect(page.locator("#successDetail")).toContainText("无法保存身份");
  await page.locator("#successLeaderboardButton").click();
  await expect(page.locator("#leaderboardMe")).toContainText("我的排名");
  expect(cloud.signups).toBe(1); expect(cloud.unknown).toEqual([]);
});

test("another tab restores the same SDK identity without another CAPTCHA", async ({ page, context }) => {
  const cloud = await installCloudFixture(context);
  await open(page); await firstSubmission(page); await expect(page.locator("#successPanel")).toBeVisible();
  const other = await context.newPage(); await open(other);
  await other.locator("#leaderboardButton").click();
  await expect(other.locator("#leaderboardMe")).toContainText("我的排名");
  await other.locator("#leaderboardBack").click(); await form(other);
  await other.locator("#submitScoreButton").click(); await expect(other.locator("#successPanel")).toBeVisible();
  expect(cloud.signups).toBe(1); expect(cloud.challenges).toBe(1);
});

test("e2e query suppresses all real-adapter networking even with enabled public config", async ({ page, context }) => {
  const cloud = await installCloudFixture(context);
  await page.goto("/?e2e=1"); await expect(page.locator("#leaderboardButton")).toBeVisible();
  await page.locator("#leaderboardButton").click(); await expect(page.locator("#leaderboardStatusTitle")).toHaveText("排行榜暂未连接");
  expect(cloud.reads).toBe(0); expect(cloud.signups).toBe(0); expect(cloud.sdkLoads).toBe(0); expect(cloud.challenges).toBe(0);
});

test("simultaneous first submissions in two tabs create only one anonymous identity", async ({ page, context }) => {
  const cloud = await installCloudFixture(context);
  const other = await context.newPage();
  await Promise.all([open(page), open(other)]);
  await Promise.all([form(page), form(other)]);
  await page.locator("#submitScoreButton").click();
  await expect(page.getByRole("button", { name: "完成测试验证码" })).toBeVisible();
  await other.locator("#submitScoreButton").click();
  await page.getByRole("button", { name: "完成测试验证码" }).click();
  await expect(page.locator("#successPanel")).toBeVisible();
  await expect(other.locator("#successPanel")).toBeVisible();
  expect(cloud.signups).toBe(1); expect(cloud.submissions).toHaveLength(2);
});

test("SDK loading failure preserves the round and lets the player retry", async ({ page, context }) => {
  const cloud = await installCloudFixture(context);
  await context.route("**/assets/vendor/supabase/supabase.js", route => route.abort());
  await open(page); await form(page); await page.locator("#submitScoreButton").click();
  await expect(page.locator("#nicknameError")).toContainText("无法恢复");
  expect(cloud.signups).toBe(0); expect(cloud.submissions).toHaveLength(0);
  await context.unroute("**/assets/vendor/supabase/supabase.js");
  await page.locator("#submitScoreButton").click();
  await page.getByRole("button", { name: "完成测试验证码" }).click();
  await expect(page.locator("#successPanel")).toBeVisible(); expect(cloud.signups).toBe(1);
});
