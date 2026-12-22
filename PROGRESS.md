# 进度

## 记录规则

- 只写当前状态、最近完成、下一步与阻塞项；每次任务结束按提交后成立的项目事实覆盖更新，不追加流水账（经过归版本历史）。
- 不记录提交号、日期、版本同步态或本机瞬时状态，避免推送或换机后文档立即失效。
- 仅在存在未完成工作或残留限制时写明做到哪、还差什么与未验证项；阶段收尾后保持极简。
- 长期结论归所属文档，范围与待定项归 `REQUIREMENTS.md`，放弃的做法与重议条件归 `DECISIONS.md`，不在此重复。

## 当前状态

阶段一纯前端垂直切片已全部完成，并达成可部署静态站点形态：主页 `src/playroom/` 书桌窗景低模 3D 场景（按需渲染、透明 DOM 焦点叠加、占位轻反馈、WebGL 不可用与运行中 `webglcontextlost`/`restored` 2D 降级）、`src/app/` 持久 canvas 暂停/恢复、镜头推近与 2D 纸面阻尼过渡、空闲预取及第 1 款游戏「弗一把」全部通过 `npm run check`（8 个测试文件、44 项测试）与实机浏览器多维度核验（含日间、预留夜间色板与灯光、黑白灰度、`prefers-reduced-motion` 及拆包隔离）。

## 最近完成

完成阶段一第 2 步（壳层过渡编排、夜间模式校验与全量验收）：

- 壳层过渡与性能拆包（`src/app/App.tsx`、`src/app/App.module.css`）：进入游戏时并行触发 `playroom.focusOn(entryId)` 镜头推近与游戏块加载，通过模块与已解析组件缓存消除 `Suspense` 微任务闪烁；2D 纸面以 `250ms` 阻尼淡入并调用 `playroom.pause()` 保留 WebGL canvas；返回主页时同步执行 2D 阻尼淡出与 `playroom.resume()` 镜头复位；主页首帧就绪后利用浏览器空闲时间预取 `cs-guess` chunk；直达或刷新 `#/cs-guess` 仍保持零 Three.js 加载。
- 夜间视觉校准与渲染器边界加固（`src/playroom/materials.ts`、`src/playroom/sceneBuilder.ts`、`src/playroom/renderer.ts`、`src/playroom/index.ts`）：修复夜间模式下接触阴影/伪 AO 误用浅色 `text-primary` 导致的泛白问题，改为锚定深色结构 Token；校准夜间冷靛灰环境漫反射、暖色台灯局部点光源与灯罩内发光柔光球；为单例 `WebGLRenderer` 增加租约回收通知与离屏/零尺寸 `ResizeObserver` 防护，并补充单例 canvas 重挂载后的首帧合成保障。
- 上线元数据与对比度守卫（`index.html`、`src/styles/tokens.ts`、`tests/tokens-contrast.test.ts`、`tests/playroom.test.ts`）：补齐内联 SVG favicon、页面描述、`viewport-fit=cover` 与随主题同步的 `<meta name="theme-color">`；新增昼夜两套语义 Token 的 WCAG AA 数学对比度测试（正文/次要字与四组功能色均 `>= 4.5:1`，`focus-ring` 非文本对比度 `>= 3:1`）及夜间 3D 点光场景单测。
- 全量实机核验：通过 `npm run check` 并在无头 Chromium/Edge 实机核验直达 `#/cs-guess` 零 `playroom` 加载、主页 1200ms 静止零重绘与 `CsGuessGame` 空闲预取、进出游戏复用同一 canvas、实时 `WEBGL_lose_context` 降级与恢复、`prefers-reduced-motion` 即时切换、黑白灰度下主页与游戏盘面层级，以及夜间模式下 3D 桌面/竖屏、2D 降级与「弗一把」对局截图。

## 下一步

与用户讨论并确认静态托管部署方案（及是否推送至远端），或按 `REQUIREMENTS.md` 规划下一阶段扩展（如开启昼夜切换交互、扩充第 2 款小游戏）。

未验证：实体手机系统软键盘真实弹出下的 `visualViewport` 贴合表现（代码已监听并忽略双指缩放，待真机实测）。

数据与名录已知限制：`Rkzinho` 在 Liquipedia 尚无个人条目与公开生日暂跳过；同步脚本当前仅抓取满足默认 `N=3, K=4` 门槛的俱乐部页面，若后续下调 `poolConfig.ts` 门槛需扩展 `isOperatingCs2` 抓取范围。

## 阻塞项

无。
