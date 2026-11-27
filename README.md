# 青蛇

一个静态浏览器贪吃蛇小游戏。游戏资源加载后可离线游玩，在线排行榜需要网络。首次从远程站点打开页面仍需联网。

## 在线游玩

<https://sunmengmm.github.io/qingshe/>

## 开始游戏

```bash
python3 -m http.server 4173 --bind 127.0.0.1
```

然后访问 <http://127.0.0.1:4173/>。方向键或 WASD 控制移动，空格键暂停；移动端支持方向按钮和滑动。

点击「开始游戏」，或按 Enter / 空格键开始。同一个主按钮随游戏状态切换为暂停、继续或再来一局；桌面位于左侧，手机和平板位于棋盘上方。棋盘覆盖层只展示状态与提示。手机和平板开始后收起介绍，保留主按钮；点击品牌可回到初始页面。切换到其他标签页时会自动暂停。

游戏仍使用 20×20 棋盘、初始三节蛇身，每颗果实加一分，沿用原来的碰撞规则和加速曲线。最佳纪录在得分时保存到浏览器，音效开关也会记住；如果浏览器禁止存储，仍可正常游戏，页面会提示无法持久保存。

## 排行榜

玩家可以查看历史前五名，在「我的排名」中也能看到自己的名次。成绩提交开放后，每局结束可选择公开昵称和本局成绩。首次提交会使用人机验证建立匿名身份，无需邮箱、密码或注册表单。云端为每个匿名身份保留最高分。本机纪录保存在浏览器。清理浏览器数据或换设备，可能无法再识别此前的个人排名。

仅正式网页 `https://sunmengmm.github.io/qingshe/` 所在的来源启用在线榜单。本地直接预览时会显示「排行榜暂未连接」。

## 自动测试

已有开发依赖时可以直接运行下列测试。需要在新开发环境中准备依赖时，按锁文件安装：

```bash
npm ci
```

项目使用已有的 Playwright，在系统 Google Chrome 和 Playwright WebKit 中运行浏览器测试：

```bash
npm test
npm run test:e2e
npm run test:e2e:reliability
```

`npm test` 检查游戏规则、记分、榜单响应和匿名会话。`npm run test:e2e` 还覆盖真实计时、键盘、触控、存储异常和榜单失败重试。Chrome 验证原生触屏滑动，WebKit 验证指针滑动与方向按钮。榜单浏览器测试以拦截的测试响应验证交互。`npm run test:e2e:reliability` 将整套检查重复三次。

测试默认自行启动静态服务器。如果本地 4173 端口已有预览服务，可以运行 `BASE_URL=http://127.0.0.1:4173 npm run test:e2e`。

## 视觉验收

先启动本地预览，再运行：

```bash
npm run test:visual
```

截图脚本用 Chrome、WebKit 捕获八个视口下的 13 种状态，共 208 张。打开 `artifacts/ui-review/index.html` 查看，`layout-report.json` 包含尺寸数据。标为「测试演示」的画面使用本地模拟数据。

可以用 `UI_REVIEW_DIR=artifacts/ui-review/round-2 npm run test:visual` 将新一轮截图存入独立目录，保留上轮结果。

## 打包预览

`node scripts/package-pages.mjs` 将静态页面、排行榜模块、共享校验和本地 SDK 复制到新建的 `_site/`。GitHub Pages 使用同一份文件清单。排行榜的数据库迁移和提交函数位于 `supabase/`。
