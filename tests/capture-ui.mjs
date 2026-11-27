import { chromium, expect, webkit } from '@playwright/test';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { installLeaderboardMock } from './fixtures/leaderboard.js';

const baseURL = process.env.BASE_URL || 'http://127.0.0.1:4173';
const directory = process.env.UI_REVIEW_DIR || 'artifacts/ui-review';
await mkdir(directory, { recursive: true });
const viewports = [
  ['desktop-1366', 1366, 768], ['desktop-1440', 1440, 900],
  ['mobile-390', 390, 844], ['mobile-430', 430, 932], ['tablet-768', 768, 1024],
  ['mobile-320', 320, 568], ['breakpoint-1000', 1000, 900], ['breakpoint-1001', 1001, 900],
];
const report = [];
const engines = [
  ['chrome', () => chromium.launch({ channel: 'chrome' })],
  ['webkit', () => webkit.launch()],
];
for (const [engine, launch] of engines) {
  const browser = await launch();
  try {
    for (const [name, width, height] of viewports) {
      const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', hasTouch: width <= 1000 });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
      await page.addInitScript(installLeaderboardMock);
      await context.route('https://**/*', route => route.abort());
      await page.goto(`${baseURL}/?e2e=1`);
      await page.evaluate(() => localStorage.setItem('qingshe-best', '5'));
      await page.reload();
      await page.waitForFunction(() => Boolean(window.__snakeTest));
      await expect(page.locator('#leaderboardButton')).toBeVisible();
      async function capture(state) {
        const path = `after-${engine}-${name}-${state}.png`;
        if (state === 'paused' || state === 'over') {
          await page.waitForFunction(() => document.activeElement === document.querySelector('#heroButton'));
        }
        await page.screenshot({ path: `${directory}/${path}`, fullPage: !['playing', 'paused', 'over'].includes(state), animations: 'disabled' });
        const layout = await page.evaluate(() => {
          const box = selector => {
            const rect = document.querySelector(selector).getBoundingClientRect();
            return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, bottom: rect.bottom };
          };
          return { viewport: { width: innerWidth, height: innerHeight }, scrollWidth: document.documentElement.scrollWidth,
            scrollHeight: document.documentElement.scrollHeight, board: box('.board-wrap'), card: box('.game-card'),
            header: box('.topbar'), primaryButton: box('#heroButton'), soundButton: box('#soundToggle'), dpad: box('.dpad'),
            panel: document.querySelector('.game-shell').dataset.view,
            state: window.__snakeTest?.snapshot() ?? null };
        });
        report.push({ engine, name, state, path, layout, errors: [...errors] });
        if (layout.scrollWidth > width) throw new Error(`${engine} ${name} ${state}: horizontal overflow`);
      }
      await capture('idle');
      await page.locator('#heroButton').click();
      for (const direction of ['right', 'right', 'right', 'up', 'up', 'up', 'left', 'left']) {
        await page.evaluate(direction => {
          window.__snakeTest.prepareTurn(direction);
          window.__snakeTest.setFoodAhead();
          window.__snakeTest.step();
        }, direction);
      }
      await capture('playing');
      await page.keyboard.press('Space');
      await capture('paused');
      await page.locator('#heroButton').click();
      await page.evaluate(() => { window.__snakeTest.setScenario('wall'); window.__snakeTest.step(); });
      await capture('over');

      await page.locator('#leaveNameButton').click();
      await page.locator('#nicknameInput').fill('最长中文昵称测试十二个字');
      await capture('nickname');
      await page.evaluate(() => { window.__mockControl.submitMode = 'pending'; });
      await page.locator('#submitScoreButton').click();
      await expect(page.locator('#submitScoreButton')).toBeDisabled();
      await capture('submitting');
      await page.evaluate(() => window.__mockControl.rejectSubmission());
      await expect(page.locator('#nicknameError')).toBeVisible();
      await capture('submit-error');
      await page.evaluate(() => { window.__mockControl.submitMode = 'success'; });
      await page.locator('#submitScoreButton').click();
      await expect(page.locator('#successPanel')).toBeVisible();
      await capture('success');
      await page.evaluate(() => { window.__mockControl.readMode = 'pending'; });
      await page.locator('#successLeaderboardButton').click();
      await expect(page.locator('#leaderboardStatusTitle')).toHaveText('正在读取排行榜');
      await capture('leaderboard-loading');
      await page.evaluate(() => window.__mockControl.resolveRead());
      await expect(page.locator('#leaderboardRows li')).toHaveCount(2);
      await capture('leaderboard');
      for (const [mode, title] of [['empty', '排行榜还空着'], ['error', '暂时无法读取排行榜']]) {
        await page.locator('#leaderboardBack').click();
        await page.evaluate(mode => { window.__mockControl.readMode = mode; }, mode);
        await page.locator('#successLeaderboardButton').click();
        await expect(page.locator('#leaderboardStatusTitle')).toHaveText(title);
        await capture(`leaderboard-${mode}`);
      }
      // A regular URL must ignore the installed test fixture and show no fake data.
      await page.goto(`${baseURL}/`);
      await expect(page.locator('#leaderboardButton')).toBeVisible();
      await page.locator('#leaderboardButton').click();
      await expect(page.locator('#leaderboardStatusTitle')).toHaveText('排行榜暂未连接');
      await capture('unconfigured');
      if (errors.length) throw new Error(errors.join('\n'));
      await context.close();
    }
  } finally {
    await browser.close();
  }
}

await writeFile(`${directory}/layout-report.json`, JSON.stringify(report, null, 2));
const files = await readdir(directory);
const oldFiles = ['desktop', 'mobile'].flatMap(device => ['idle', 'playing', 'over'].map(state => `before-${device}-${state}.png`)).filter(path => files.includes(path));
const figures = paths => paths.map(path => `<figure><a href="${path}"><img src="${path}" alt="${path}" loading="lazy"></a><figcaption>${path}</figcaption></figure>`).join('');
await writeFile(`${directory}/index.html`, `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>青蛇 · 视觉验收</title><style>body{margin:24px;background:#08120d;color:#eaf7ee;font:15px system-ui}h1{font-size:24px}h2{margin-top:40px}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(280px,100%),1fr));gap:24px}figure{margin:0}img{width:100%;max-height:540px;object-fit:contain;object-position:top;background:#0c1711;border:1px solid #304539}a{color:#b9f27c}figcaption{margin:10px 0;font-size:12px}</style><h1>青蛇 · 视觉验收</h1><p>${report.length} 张本地截图。标有「测试演示」的画面使用模拟榜单和提交结果。</p>${oldFiles.length ? `<h2>改版前</h2><section>${figures(oldFiles)}</section>` : ''}${engines.map(([engine]) => `<h2>${engine}</h2><section>${figures(report.filter(row => row.engine === engine).map(row => row.path))}</section>`).join('')}</html>`);
console.log(`Saved ${report.length} screenshots and layout-report.json to ${directory}`);
