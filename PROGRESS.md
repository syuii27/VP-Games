# 进度

## 记录规则

- 只写当前状态、最近完成、下一步与阻塞项；每次任务结束按提交后成立的项目事实覆盖更新，不追加流水账（经过归版本历史）。
- 不记录提交号、日期、版本同步态或本机瞬时状态，避免推送或换机后文档立即失效。
- 仅在存在未完成工作或残留限制时写明做到哪、还差什么与未验证项；阶段收尾后保持极简。
- 长期结论归所属文档，范围与待定项归 `REQUIREMENTS.md`，放弃的做法与重议条件归 `DECISIONS.md`，不在此重复。

## 当前状态

阶段一纯前端垂直切片已全部完成并经实机体验打磨，达成可部署静态站点形态：主页 `src/playroom/` 书桌窗景低模 3D 场景（含昼夜实时切换与台灯开关、临界阻尼弹簧物件交互、亚像素零抖动标签投影、按需渲染与 2D 降级）、`src/app/` 镜头推近与 2D 纸面重叠阻尼过渡及第 1 款游戏「弗一把」（含局内昼夜切换）均已通过 `npm run check`（8 个测试文件、44 项测试）与多状态实机浏览器核验。

## 最近完成

针对实机使用反馈完成四项交互、视觉与昼夜体验专项打磨：

- 实时昼夜切换闭环（`src/styles/theme.ts`、`src/playroom/materials.ts`、`src/playroom/sceneBuilder.ts`、`src/playroom/index.ts`、`src/games/cs-guess/ui/CsGuessGame.tsx`）：新增全站昼夜状态与 `vp:theme:v1` 本地持久化；主页点击 3D 桌面台灯或右上角日月图标按钮、以及「弗一把」顶栏左侧日月图标按钮均可实时切换「暖阳木桌 ⇄ 暖灯胡桃夜」并跨视图同步，3D 场景原地更新材质色值、天色渐变、接触阴影色调与方向光/暖色点光源（不重建 WebGL 上下文）。
- 零抖动亚像素标签追踪（`src/playroom/sceneBuilder.ts`、`src/playroom/index.ts`、`src/playroom/playroom.module.css`）：改为预计算手账本静止局部 8 角点与独立固定标签锚点，移除 `Math.round` 整像素取整与每帧 `Box3.setFromObject` 动态重算，以原子化浮点 `translate3d(..., 0)` 同步 GPU 合成，并收柔鼠标微倾幅度和阻尼；实机 17 点水平扫动验证 `maxWidthDiff = 0`、位移增量平滑单调零来回跳动。
- 物件交互手感升级（`src/playroom/sceneBuilder.ts`、`src/playroom/index.ts`）：为所有可点 3D 物件补充悬停 `pointer` 手型光标、悬停微反馈与 `pointerdown` 按压阻尼；将僵硬的单轴正弦抖动替换为临界阻尼弹簧驱动：台灯灯罩按下回弹并切换昼夜、盆栽轻压微扁后 7 片叶片分层自然轻摇、搁板书本与器皿绕各自底边贴板轻晃、手账本悬停与按压时双页微幅舒展呼应。
- 重叠丝滑过渡（`src/playroom/index.ts`、`src/app/App.tsx`、`src/app/App.module.css`）：用确定性零回弹 `easeOutCalm` 曲线替代拖尾指数衰减，进入游戏时镜头 `340ms` 顺滑推进并在 `44%` 处无停顿衔接 2D 纸面微缩放淡入；返回主页时 2D 淡出与 `320ms` 镜头拉远并行、手账标签延后至 `56%` 处柔和淡回；同步更新 `REQUIREMENTS.md`、`DECISIONS.md`、`docs/style-guide.md` 与 `docs/architecture.md`。

## 下一步

与用户讨论并确认静态托管部署方案（及是否推送至远端），或按 `REQUIREMENTS.md` 规划下一阶段扩展（如第 2 款小游戏）。

未验证：实体手机系统软键盘真实弹出下的 `visualViewport` 贴合表现（代码已监听并忽略双指缩放，待真机实测）。

数据与名录已知限制：`Rkzinho` 在 Liquipedia 尚无个人条目与公开生日暂跳过；同步脚本当前仅抓取满足默认 `N=3, K=4` 门槛的俱乐部页面，若后续下调 `poolConfig.ts` 门槛需扩展 `isOperatingCs2` 抓取范围。

## 阻塞项

无。
