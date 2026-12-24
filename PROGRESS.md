# 进度

## 记录规则

- 只写当前状态、最近完成、下一步与阻塞项；每次任务结束按提交后成立的项目事实覆盖更新，不追加流水账（经过归版本历史）。
- 不记录提交号、日期、版本同步态或本机瞬时状态，避免推送或换机后文档立即失效。
- 仅在存在未完成工作或残留限制时写明做到哪、还差什么与未验证项；阶段收尾后保持极简。
- 长期结论归所属文档，范围与待定项归 `REQUIREMENTS.md`，放弃的做法与重议条件归 `DECISIONS.md`，不在此重复。

## 当前状态

阶段一纯前端垂直切片已完成核心功能、视觉与性能精修、「弗一把」5 层正交名录及原生 History 干净路径路由（`/` 与 `/friberg`），达成面向 Cloudflare Pages 等支持 SPA 回退托管平台的静态站点形态：主页 `src/playroom/` 3D 书桌窗景、`src/app/` 视图过渡与焦点管理、首次跟随系统深色偏好且声明 `color-scheme` 防浏览器自动反色的昼夜双态闭环、减弱动效、2D 降级排版及「弗一把」（截止 `singapore-2026`，230 人活跃名录、19 支现役一线队、9 位顶尖主教练、30 位中国战队 Major 选手）均已通过 `npm run check`（8 个测试文件、53 项测试）。

## 最近完成

完成正式部署流第 1 步——由 Hash 路由切换为原生 History API 干净路径：

- 路由与构建基准调整（`vite.config.ts`、`src/games/registry.ts`、`src/app/router.ts`、`src/app/App.tsx`）：将 Vite `base` 改为 `'/'` 以支持多级路径静态资源加载；在游戏登记表增加 `slug` 字段并将「弗一把」路径设为 `/friberg`（不改动 `id` 与 `localStorage` 键名）；路由改为原生 `history.pushState` / `replaceState` 与 `popstate` 同步，未知路径归一回 `/`，兼容旧 `#/cs-guess` 书签与 `/cs-guess` 自动规范化至 `/friberg`。
- 测试与规范同步（`tests/router.test.ts`、`docs/architecture.md`、`DECISIONS.md`）：扩充干净路径解析、大小写/尾斜杠归一、多级未知路径回退与旧 Hash 书签兼容断言；更新架构路由契约并原地改写路由决策记录，全量通过 `npm run check` 及本地 `vite preview` SPA 回退 HTTP 探测。

## 下一步

1. 配置 GitHub Actions CI（固定 Node 22 自动执行 `npm ci` 与 `npm run check`）。
2. 接入 Cloudflare Pages 自动部署（关联 GitHub `main` 分支，替代临时 `dist` 上传），并在真机上完成待核对项实测。
3. 选购并绑定正式域名（根域名预留给未来个人主页/博客，游戏站部署于独立子域名，并为联机接口预留分层）。
4. 部署稳定后，推进「弗一把」跨设备房间码联机模式（沉淀可复用的实时房间底座，供后续第 2 款 3D 桌面棋盘游戏复用）。

未验证：实体浏览器内的历史前进/后退动画衔接与地址栏归一化体感（路由纯函数单测与 `vite preview` SPA 200 回退已验证），以及前序精修的电脑顶栏对齐观感、手机 Edge 系统深色模式自动切入与手动切回日间防反色实测、3D 镜头推进流畅度真机体感（待本地或步骤 3 接入 Cloudflare Pages 后实体设备确认）；极端强制覆盖全部网页深色的第三方浏览器实验开关仍可能无视 `color-scheme: only light`。

数据与名录已知限制：`Rkzinho` 在 Liquipedia 尚无个人条目与公开生日暂跳过；同步脚本当前抓取 37 支 2021 起高频且近期参赛俱乐部页面以核实 `isOperatingCs2` 与下放阵容，若后续大幅下调 `poolConfig.ts` 战队门槛需同步放宽抓取范围。

## 阻塞项

无。
