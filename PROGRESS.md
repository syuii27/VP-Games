# 进度

## 记录规则

- 只写当前状态、最近完成、下一步与阻塞项；每次任务结束按提交后成立的项目事实覆盖更新，不追加流水账（经过归版本历史）。
- 不记录提交号、日期、版本同步态或本机瞬时状态，避免推送或换机后文档立即失效。
- 仅在存在未完成工作或残留限制时写明做到哪、还差什么与未验证项；阶段收尾后保持极简。
- 长期结论归所属文档，范围与待定项归 `REQUIREMENTS.md`，放弃的做法与重议条件归 `DECISIONS.md`，不在此重复。

## 当前状态

第 1 款游戏「弗一把」的完整前端闭环与主页 `src/playroom/` 交互式书桌窗景 3D 场景（含按需渲染、透明 DOM 焦点叠加、占位轻反馈与 WebGL 不可用 2D 降级）均已实现，并通过 `npm run check`（7 个测试文件、37 项测试）与实机浏览器多视口及 WebGL 禁用降级核验。阶段一剩余壳层过渡编排（保留 canvas 的暂停/恢复、镜头推近与 2D 纸面淡入淡出、游戏 chunk 空闲预取）与整体验收待在第二步完成。

## 最近完成

完成主页 3D 场景与 2D 降级里程碑（拆分两步中的第 1 步）：

- WebGL 单例与渲染生命周期（`src/playroom/renderer.ts`）：封装模块单例 `WebGLRenderer`（规避 StrictMode 重复创建 context）、DPR 上限 2、sRGB 输出与 `NeutralToneMapping`、`PCFSoftShadowMap`，并接入 `webglcontextlost` / `webglcontextrestored` 与 WebGL 可用性探测。
- 语义材质与程序化微缩 3D 场景（`src/playroom/materials.ts`、`src/playroom/sceneBuilder.ts`、`src/playroom/cameraFraming.ts`）：全量颜色与光源由 `src/styles/tokens.ts` 驱动；构建带真实凹入拱窗与天色的暖米背墙、悬空橡木搁板及中性色摆件、宽幅暖橡木桌面、功能色主入口「摊开的选手档案手账本」（含档案卡、微型线索格、陶红书签带与铅笔）以及中性色台灯、盆栽与桌面两侧平衡摆件；采用单一方向光软阴影配接触阴影平面与伪 AO 接缝；按竖屏优先计算斜正视相机构图与克制微倾范围。
- 按需渲染、无障碍叠加与 2D 降级（`src/playroom/index.ts`、`src/playroom/fallback2d.ts`、`src/playroom/playroom.module.css`）：交互与阻尼动画使用 `THREE.MathUtils.damp`，静止后停止 `requestAnimationFrame`；为手账本同步投影透明 DOM 按钮（支持键盘 Tab、`focus-ring`、`aria-label` 与触控拖动阈值防误触）及克制 `弗一把 ›` 标签；占位物件支持轻阻尼点击反馈但不跳转；WebGL 不可用或 context 丢失时切换至同色板静态 2D 桌面入口。
- 壳层承接与测试验证（`src/app/App.tsx`、`src/app/App.module.css`、`tests/playroom.test.ts`）：主页容器升级为全视口舞台并移除临时占位按钮样式；新增相机响应式构图、微倾钳制与场景构建单测；通过 `npm run check`，并在真实浏览器核验 `1280x800` 桌面端、键盘焦点框、`375x812` 竖屏布局、静止零重绘（`renderCount` 保持不变）、台灯轻反馈、点击手账本进出「弗一把」闭环，以及 Edge 禁用 WebGL 下的同色板 2D 降级页面。

## 下一步

推进第 2 步（壳层过渡编排与上线收尾）：

- 在 `src/app/App.tsx` 与 `src/app/App.module.css` 接入 `playroom` 的持久挂载与 `pause()` / `resume()`（进游戏暂停渲染循环并保留 canvas，返回直接恢复，且直达 `#/cs-guess` 仍不加载 Three.js）。
- 编排点击入口物件触发 `focusOn(entryId)` 镜头推近 -> 2D 纸面淡入、返回主页 2D 纸面 `220–280ms` 阻尼淡出与镜头平滑复位（遵守 `prefers-reduced-motion`），以及主页首帧就绪后空闲预取 `cs-guess` chunk。
- 补齐 `index.html` 上线基础元数据并完成阶段一全量验收（含灰度层级、`prefers-reduced-motion` 与过渡实机核验）；部署方案留待后续讨论。

未验证：实体手机系统软键盘真实弹出下的 `visualViewport` 贴合表现；夜间色板实机渲染对比；主页 3D 场景在 `prefers-reduced-motion` 开启态与黑白灰度下的实机截图核验；`webglcontextlost` 运行中丢失并恢复的实时触发；第 2 步镜头推近/退场过渡与空闲预取（待下一步实现）。

数据与名录已知限制：`Rkzinho` 在 Liquipedia 尚无个人条目与公开生日暂跳过；同步脚本当前仅抓取满足默认 `N=3, K=4` 门槛的俱乐部页面，若后续下调 `poolConfig.ts` 门槛需扩展 `isOperatingCs2` 抓取范围。

## 阻塞项

无。
