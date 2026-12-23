# 进度

## 记录规则

- 只写当前状态、最近完成、下一步与阻塞项；每次任务结束按提交后成立的项目事实覆盖更新，不追加流水账（经过归版本历史）。
- 不记录提交号、日期、版本同步态或本机瞬时状态，避免推送或换机后文档立即失效。
- 仅在存在未完成工作或残留限制时写明做到哪、还差什么与未验证项；阶段收尾后保持极简。
- 长期结论归所属文档，范围与待定项归 `REQUIREMENTS.md`，放弃的做法与重议条件归 `DECISIONS.md`，不在此重复。

## 当前状态

阶段一纯前端垂直切片已完成全部核心功能、视觉物理光学精修、实机体验问题修复及第 1 款游戏「弗一把」名录 5 层正交规则优化，达成可部署静态站点形态：主页 `src/playroom/` 3D 书桌窗景（按需阴影贴图更新与静态颗粒纹理）、`src/app/` 视图过渡与焦点管理、首次跟随系统深色偏好且声明 `color-scheme` 防浏览器自动反色的昼夜双态闭环、减弱动效、2D 降级排版及「弗一把」（截止 `singapore-2026`，230 人活跃名录、19 支现役一线队、9 位顶尖主教练、30 位中国战队 Major 选手）均已通过 `npm run check`（8 个测试文件、52 项测试）。

## 最近完成

完成基于真机与桌面实测反馈的体验与性能精修：

- 顶栏对齐与搜索文案细节（`src/games/cs-guess/ui/Icons.tsx`、`CsGuessGame.module.css`、`CsGuessGame.tsx`、`Modals.tsx`、`SearchBar.tsx`、`engine/search.ts`）：统一 `backButton` 固定 `40px` 高度与 `line-height: 1` 并微调中文基线以修复 Windows 桌面端「主页」偏高问题，几何居中月亮/统计/重开图标；搜索匹配高亮升级为 `findHighlightRange`（对齐 NFKD 变音符忽略与去空格匹配）；规则弹窗清理旧命名并更新 5 层名录摘要，同步 `docs/game-cs-guess.md` 列头措辞。
- 系统深色模式跟随与防浏览器强制反色（`index.html`、`src/styles/theme.ts`、`tokens.ts`、`global.css`、`docs/style-guide.md`、`REQUIREMENTS.md`）：首次访问无本地偏好时自动跟随系统 `prefers-color-scheme` 并监听实时切换，手动切换后本地持久化覆盖；通过首帧内联脚本、`<meta name="color-scheme">` 与 CSS `color-scheme`（日间 `only light` / 夜间 `dark`）同步声明防止移动浏览器（如手机 Edge）算法反色扭曲色板并消除夜间首帧闪白。
- 3D 进游戏镜头掉帧优化（`src/playroom/renderer.ts`、`sceneBuilder.ts`、`index.ts`、`playroom.module.css`、`src/app/App.tsx`、`App.module.css`、`src/games/cs-guess/data/index.ts`、`engine/game.ts`、`docs/architecture.md`）：关闭 Three.js 每帧自动重算阴影（`shadowMap.autoUpdate = false`）改为脏标记按需刷新并取消手账本扁平装饰与表盘刻度的无用阴影投射；将两处全屏动态 SVG `feTurbulence` 滤镜替换为共享的 `64x64` 2-bit 静态哑光颗粒 PNG 纹理；缓存并空闲预热「弗一把」派生池/索引/消歧标签以消除切换时的主线程重复计算；修正动画首帧 `dt` 归零问题并将 3D 推进交接后移至缓落段（`420ms` 推进、`72%` 交接、`240ms` 纸面淡入），降低镜头峰值双层合成争抢。
- 测试覆盖（`tests/tokens-contrast.test.ts`、`cs-guess-engine.test.ts`、`playroom.test.ts`）：补充系统深色解析、`color-scheme` 与 meta 同步、`findHighlightRange` 变音符/组合附加符高亮、手账本扁平装饰阴影剔除断言，全量通过 `npm run check`。

## 下一步

1. 协助用户推进正式静态部署流（推送至 GitHub、配置 CI 与 Cloudflare Pages 自动部署、选购并绑定正式域名，替代临时 `dist` 上传）。
2. 部署稳定后，优先推进「弗一把」跨设备房间码联机模式（沉淀可复用的实时房间底座，供后续第 2 款 3D 桌面棋盘游戏复用）。

未验证：本次修改后的电脑浏览器顶栏对齐观感、手机 Edge 系统深色模式自动切入与手动切回日间防反色实测、以及 3D 镜头推进流畅度真机体感（待用户本地或重新发布后在实体设备上确认）；极端强制覆盖全部网页深色的第三方浏览器实验开关仍可能无视 `color-scheme: only light`。

数据与名录已知限制：`Rkzinho` 在 Liquipedia 尚无个人条目与公开生日暂跳过；同步脚本当前抓取 37 支 2021 起高频且近期参赛俱乐部页面以核实 `isOperatingCs2` 与下放阵容，若后续大幅下调 `poolConfig.ts` 战队门槛需同步放宽抓取范围。

## 阻塞项

无。
