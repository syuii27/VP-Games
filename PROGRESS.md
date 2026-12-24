# 进度

## 记录规则

- 只写当前状态、最近完成、下一步与阻塞项；每次任务结束按提交后成立的项目事实覆盖更新，不追加流水账（经过归版本历史）。
- 不记录提交号、日期、版本同步态或本机瞬时状态，避免推送或换机后文档立即失效。
- 仅在存在未完成工作或残留限制时写明做到哪、还差什么与未验证项；阶段收尾后保持极简。
- 长期结论归所属文档，范围与待定项归 `REQUIREMENTS.md`，放弃的做法与重议条件归 `DECISIONS.md`，不在此重复。

## 当前状态

阶段一纯前端垂直切片已完成核心功能、视觉与性能精修、「弗一把」5 层正交名录、原生 History 干净路径路由（`/` 与 `/friberg`）、GitHub Actions CI（已云端通过）及 Cloudflare Workers Static Assets 部署配置（`wrangler.jsonc`）：主页 `src/playroom/` 3D 书桌窗景、`src/app/` 视图过渡与焦点管理、首次跟随系统深色偏好且声明 `color-scheme` 防浏览器自动反色的昼夜双态闭环、减弱动效、2D 降级排版及「弗一把」（截止 `singapore-2026`，230 人活跃名录、19 支现役一线队、9 位顶尖主教练、30 位中国战队 Major 选手）均已通过 `npm run check`（8 个测试文件、52 项测试）。

## 最近完成

完成正式部署流第 2 步云端验收与第 3 步代码侧准备：

- GitHub Actions CI 云端验收通过（`.github/workflows/ci.yml`、`.nvmrc`）：`main` 分支首次云端运行绿色通过。
- Cloudflare Workers Static Assets 配置（`wrangler.jsonc`、`.gitignore`、`docs/architecture.md`、`DECISIONS.md`）：新增显式静态资源与 `single-page-application` 回退配置（不增加 npm 运行时或开发依赖），忽略本地 `.wrangler/` 缓存，并同步架构与选型决策记录，为后续同项目无缝接入 Durable Objects 联机房间铺路。

## 下一步

1. 用户推送本地提交至 `origin/main` 并在 Cloudflare Workers 控制台点击 Deploy 完成首次自动部署。
2. 在生成的 `*.workers.dev` 线上地址完成真机与桌面验收（干净路径刷新与前进后退、桌面顶栏对齐、手机 Edge 深色自动切入与日间防反色、3D 推进流畅度）。
3. 选购并绑定正式域名（根域名预留给未来个人主页/博客，游戏站部署于独立子域名）。
4. 部署稳定后，推进「弗一把」跨设备房间码联机模式（在同 Workers 项目中接入 Durable Objects 沉淀实时房间底座，供后续第 2 款 3D 桌面棋盘游戏复用）。

未验证：Cloudflare Workers 云端首次构建、自动部署及 `*.workers.dev` 线上 SPA 回退结果（待用户 `git push` 并在控制台点击 Deploy 后确认）；实体浏览器内的历史前进/后退动画衔接与地址栏归一化体感（路由纯函数单测与 `vite preview` SPA 200 回退已验证），以及前序精修的电脑顶栏对齐观感、手机 Edge 系统深色模式自动切入与手动切回日间防反色实测、3D 镜头推进流畅度真机体感（待线上部署后在实体设备确认）；极端强制覆盖全部网页深色的第三方浏览器实验开关仍可能无视 `color-scheme: only light`。

数据与名录已知限制：`Rkzinho` 在 Liquipedia 尚无个人条目与公开生日暂跳过；同步脚本当前抓取 37 支 2021 起高频且近期参赛俱乐部页面以核实 `isOperatingCs2` 与下放阵容，若后续大幅下调 `poolConfig.ts` 战队门槛需同步放宽抓取范围。

## 阻塞项

无。
