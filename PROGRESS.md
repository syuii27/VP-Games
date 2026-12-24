# 进度

## 记录规则

- 只写当前状态、最近完成、下一步与阻塞项；每次任务结束按提交后成立的项目事实覆盖更新，不追加流水账（经过归版本历史）。
- 不记录提交号、日期、版本同步态或本机瞬时状态，避免推送或换机后文档立即失效。
- 仅在存在未完成工作或残留限制时写明做到哪、还差什么与未验证项；阶段收尾后保持极简。
- 长期结论归所属文档，范围与待定项归 `REQUIREMENTS.md`，放弃的做法与重议条件归 `DECISIONS.md`，不在此重复。

## 当前状态

阶段一纯前端垂直切片已完成核心功能、视觉与性能精修、「弗一把」5 层正交名录、原生 History 干净路径路由（`/` 与 `/friberg`）、GitHub Actions CI（已云端通过）及 Cloudflare Workers Static Assets 部署配置（`wrangler.jsonc`）：主页 `src/playroom/` 3D 书桌窗景、`src/app/` 视图过渡与焦点管理、首次跟随系统深色偏好且声明 `color-scheme` 防浏览器自动反色的昼夜双态闭环、减弱动效、2D 降级排版及「弗一把」（截止 `singapore-2026`，230 人活跃名录、19 支现役一线队、9 位顶尖主教练、30 位中国战队 Major 选手）均已通过 `npm run check`（8 个测试文件、52 项测试）。

## 最近完成

完成 Cloudflare Workers 首次自动部署，并修复线上实测反馈的两项 3D 手账本渲染与帧率问题：

- Cloudflare Workers Static Assets 首次自动上线：通过 GitHub 联动自动构建发布至 `*.workers.dev` 测试域，干净路径 `/friberg` 及基础功能实测可用。
- 手账本交互、阴影与焦点修复（`src/playroom/sceneBuilder.ts`、`materials.ts`、`index.ts`、`src/app/App.tsx`、`App.module.css`、`tests/playroom.test.ts`、`docs/architecture.md`）：关闭悬浮书本 `liftGroup` 的主阴影贴图投射（保留 `receiveShadow = true` 与静态铅笔阴影）并改由专属动态 `contactShadow` 承担柔和落地与悬浮反馈，消除点击进游戏回落期间撞入旧阴影贴图导致的昼夜书页光照异常及 hover/unhover 期间的每帧全场景阴影重建；`shadowDirty` 改为仅追踪真实投射阴影的占位道具且不再在过渡期间跳过更新；鼠标移动占位物射线拾取合入每帧单次 `rAF` 执行、缓存容器尺寸并精简书本拾取目标至 5 个主体结构件；`onFocus` 改按 `:focus-visible` 触发、`resetAllInteractiveStates` 补清 `focused`，且鼠标/触屏点击退出返回主页时将焦点归位至主页 `<main>` 容器而非强行聚焦手账本按钮，修复返回主页书本悬空卡住问题。

## 下一步

1. 用户推送修复提交至 `origin/main`，自动部署后复验手账本悬停浮沉流畅度、昼夜点击进游戏过场书本光照，以及进出游戏返回主页书本自然落位。
2. 选购并绑定正式域名（根域名预留给未来个人主页/博客，游戏站部署于独立子域名，并按需关闭默认 `workers.dev` 地址）。
3. 部署稳定后，推进「弗一把」跨设备房间码联机模式（在同 Workers 项目中接入 Durable Objects 沉淀实时房间底座，供后续第 2 款 3D 桌面棋盘游戏复用）。

未验证：本次 3D 书本悬停浮沉帧率、昼夜点击进游戏过场光照及退出返回主页焦点落位修复的线上实机体感（待用户 `git push` 自动发布至 Workers 后确认）；极端强制覆盖全部网页深色的第三方浏览器实验开关仍可能无视 `color-scheme: only light`。

数据与名录已知限制：`Rkzinho` 在 Liquipedia 尚无个人条目与公开生日暂跳过；同步脚本当前抓取 37 支 2021 起高频且近期参赛俱乐部页面以核实 `isOperatingCs2` 与下放阵容，若后续大幅下调 `poolConfig.ts` 战队门槛需同步放宽抓取范围。

## 阻塞项

无。
