# 进度

## 记录规则

- 只写当前状态、最近完成、下一步与阻塞项；每次任务结束按提交后成立的项目事实覆盖更新，不追加流水账（经过归版本历史）。
- 不记录提交号、日期、版本同步态或本机瞬时状态，避免推送或换机后文档立即失效。
- 仅在存在未完成工作或残留限制时写明做到哪、还差什么与未验证项；阶段收尾后保持极简。
- 长期结论归所属文档，范围与待定项归 `REQUIREMENTS.md`，放弃的做法与重议条件归 `DECISIONS.md`，不在此重复。

## 当前状态

阶段一纯前端垂直切片已完成全部核心功能、视觉物理光学精修及全量规格/代码审查修复，达成可部署静态站点形态：主页 `src/playroom/` 3D 书桌窗景、`src/app/` 视图过渡与焦点管理、昼夜双态与减弱动效闭环、2D 降级排版及第 1 款游戏「弗一把」均已通过 `npm run check`（8 个测试文件、49 项测试）与无头 Chromium 实机断言和截图核验。

## 最近完成

按四批次完成独立代码与规格审查发现的 14 项问题修复并同步文档：

- 动效、对比度与无障碍（`src/styles/tokens.ts`、`src/styles/motion.ts`、`src/app/App.tsx`、`src/games/cs-guess/ui/*.module.css`、`src/playroom/playroom.module.css`）：`prefers-reduced-motion` 通过模块单例 `MediaQueryList` 实时驱动内联 `--motion-*` 变量为 `0ms`（跨昼夜切换保持生效）；修复夜间/日间对比度不足的提示文、揭晓标签、外链与结算图标并补入单测；补齐 `<main>` 地标唯一性与进出游戏焦点迁移/恢复。
- 路由抢占、会话存档与加载兜底（`src/app/App.tsx`、`src/games/cs-guess/storage.ts`）：退出过渡期间的 `hashchange` 与重入操作可抢占并保持地址与视图严格同步；`localStorage` 不可用时默认内存降级存储改为模块级会话共享，跨主页与游戏往返保留进度与统计；`import('../playroom')` 加载失败时展示同色板内联游戏入口与重试按钮。
- 3D 交互、WebGL 生命周期与 2D 降级（`src/playroom/index.ts`、`src/playroom/renderer.ts`、`src/playroom/cameraFraming.ts`、`src/playroom/playroom.module.css`）：`webglcontextlost` 时禁用并隐藏 3D 透明入口层与颗粒层，避免重复可聚焦控件与顶部色差；补齐主鼠标键过滤、指针捕获与切出/恢复状态重置；视口缩放期间实时更新进行中的镜头目标而不中断平滑过渡；去除初始化前的多余探测 WebGL 上下文；优化短横屏（`667x375`）2D 降级首屏与顶栏净空；打通 `controller.setTheme()` 与全局主题同步，消除相机 `targetY` 与聚焦缩放比例的阈值阶跃并补充单测。
- 文档同步（`docs/style-guide.md`、`docs/architecture.md`、`DECISIONS.md`）：对齐夜间聚光灯主光源、拱窗与台灯当前实现、`src/app/` 与 `src/games/cs-guess/storage.ts` 目录说明及 3D 物理实体固有色昼夜恒定决策。

## 下一步

与用户讨论并确认静态托管部署方案（及是否推送至远端），或按 `REQUIREMENTS.md` 规划下一阶段扩展。

未验证：实体手机系统软键盘真实弹出下的 `visualViewport` 贴合表现（代码已监听并忽略双指缩放，待真机实测）。

数据与名录已知限制：`Rkzinho` 在 Liquipedia 尚无个人条目与公开生日暂跳过；同步脚本当前仅抓取满足默认 `N=3, K=4` 门槛的俱乐部页面，若后续下调 `poolConfig.ts` 门槛需扩展 `isOperatingCs2` 抓取范围。

## 阻塞项

无。
