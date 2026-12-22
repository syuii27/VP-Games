# 进度

## 记录规则

- 只写当前状态、最近完成、下一步与阻塞项；每次任务结束按提交后成立的项目事实覆盖更新，不追加流水账（经过归版本历史）。
- 不记录提交号、日期、版本同步态或本机瞬时状态，避免推送或换机后文档立即失效。
- 仅在存在未完成工作或残留限制时写明做到哪、还差什么与未验证项；阶段收尾后保持极简。
- 长期结论归所属文档，范围与待定项归 `REQUIREMENTS.md`，放弃的做法与重议条件归 `DECISIONS.md`，不在此重复。

## 当前状态

第 1 款游戏「弗一把」纯前端完整垂直闭环（Liquipedia 离线同步工具、截止 `singapore-2026` 的 320 人正式名录、Zod schema、纯逻辑引擎、本地存储适配与 2D 纸面界面）已完成并通过 `npm run check` 及真实浏览器多端核验。主页 Three.js 书桌窗景 3D 场景、按需渲染、WebGL 2D 降级与主页到游戏的过渡编排尚未实现。

## 最近完成

实现 `src/games/cs-guess/storage.ts`（`vp:cs-guess:stats:v1` / `vp:cs-guess:save:v1` 容错与内存降级）与 `src/games/cs-guess/ui/` 全部 2D 纸面组件（`GuessTable`、`SearchBar`、`Modals`、`useVisualViewport`、`CsGuessGame`），严格复用语义 CSS 变量、非纯色冗余三态边框/箭头、安静阻尼动效与 `prefers-reduced-motion`；补齐 `tests/cs-guess-storage.test.ts`，通过 `npm run check`（6 文件 32 项测试），并在预览服务中实测 `1280x800`、`375x812`（8 列免横滑）与 `320x640`（横滑并左冻结昵称列）的完整交互与刷新续存闭环。

## 下一步

实现主页 `src/playroom/` 交互式书桌窗景低模 3D 场景（暖阳木桌、内凹拱窗、摊开的手账本主入口、台灯/搁板/盆栽占位物件、单方向光阴影与伪 AO、按需渲染、透明 DOM 焦点按钮、WebGL 不可用同色板静态 2D 降级），并在 `src/app/` 接入镜头推近/退场过渡与游戏块空闲预取，完成阶段一全部验收标准。

未验证：真机移动浏览器软键盘实际弹出下的 `visualViewport` 贴合表现（已在代码实现监听，尚未在实体手机系统软键盘下实测）；主页 3D 场景与 WebGL 按需渲染/降级（待下一步实现）。

## 阻塞项

无。
