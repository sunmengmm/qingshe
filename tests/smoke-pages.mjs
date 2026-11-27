import assert from "node:assert/strict";
import { chromium, expect, webkit } from "@playwright/test";
import { installCloudFixture } from "./fixtures/cloud.js";

const url = new URL(process.env.BASE_URL || "http://127.0.0.1:4174/qingshe/");
assert.equal(url.protocol, "http:");
assert.equal(url.hostname, "127.0.0.1");
assert.match(url.pathname, /^\/qingshe\/$/);
for (const path of [
  ".git/config", ".env", "docs/leaderboard/IMPLEMENTATION_PLAN.md",
  "tests/fixtures/cloud.js", "supabase/dashboard/generated/submit-score.ts", "package.json",
]) {
  const response = await fetch(new URL(path, url));
  assert.equal(response.status, 404, path);
}

for (const [name, launch] of [
  ["chrome", () => chromium.launch({ channel: "chrome" })],
  ["webkit", () => webkit.launch()],
]) {
  const browser = await launch();
  try {
    const errors = [];
    const open = async (context, checkFixture) => {
      const page = await context.newPage();
      page.on("pageerror", error => errors.push(error.name));
      page.on("response", response => {
        const target = new URL(response.url());
        if (target.origin === url.origin && response.status() >= 400) errors.push(target.pathname);
      });
      await page.goto(url.href);
      await expect(page.locator("#leaderboardButton")).toBeVisible();
      assert.equal(await page.evaluate(() => typeof window.__snakeTest), "undefined");
      await checkFixture(page);
      await context.close();
    };
    const offline = await browser.newContext();
    const external = [];
    await offline.route("https://**/*", route => { external.push(new URL(route.request().url()).hostname); return route.abort(); });
    await open(offline, async page => {
      await page.locator("#leaderboardButton").click();
      const board = page.getByRole("region", { name: "青蛇排行榜" });
      await expect(board.getByRole("status")).toContainText("排行榜暂未连接");
      await expect(board.getByRole("heading", { name: "青蛇排行榜" })).toBeFocused();
      await page.locator("#leaderboardBack").click();
      await page.locator("#heroButton").click();
      await expect(page.locator("#gameStatus")).toHaveText("游走中");
    });
    assert.deepEqual(external, []);

    const configured = await browser.newContext();
    const cloud = await installCloudFixture(configured);
    await open(configured, async page => {
      await page.locator("#leaderboardButton").click();
      await expect(page.locator("#leaderboardStatusTitle")).toHaveText("排行榜还空着");
      assert.equal(cloud.sdkLoads, 0);
      await page.locator("#leaderboardBack").click();
      await page.locator("#heroButton").click();
      await expect(page.locator("#leaveNameButton")).toBeVisible({ timeout: 10000 });
      await page.locator("#leaveNameButton").click();
      const nickname = page.getByRole("textbox", { name: "公开昵称" });
      await expect(nickname).toBeFocused();
      await expect(nickname).toHaveAccessibleDescription(/1–12 个字符/);
      await nickname.fill("发布包测试");
      await page.locator("#submitScoreButton").click();
      await page.getByRole("button", { name: "完成测试验证码" }).click();
      await expect(page.getByRole("heading", { name: "本局成绩已提交。" })).toBeFocused();
      assert.equal(cloud.sdkLoads, 1);
      assert.equal(cloud.submissions.length, 1);
      assert.deepEqual(cloud.unknown, []);
    });
    assert.deepEqual(errors, []);
    console.log(`${name}: /qingshe/ loads game, leaderboard modules and lazy SDK; cloud calls intercepted`);
  } finally {
    await browser.close();
  }
}
