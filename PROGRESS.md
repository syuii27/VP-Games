# 进度

## 记录规则

- 只写当前状态、最近完成、下一步与阻塞项；每次任务结束按提交后成立的项目事实覆盖更新，不追加流水账（经过归版本历史）。
- 不记录提交号、日期、版本同步态或本机瞬时状态，避免推送或换机后文档立即失效。
- 仅在存在未完成工作或残留限制时写明做到哪、还差什么与未验证项；阶段收尾后保持极简。
- 长期结论归所属文档，范围与待定项归 `REQUIREMENTS.md`，放弃的做法与重议条件归 `DECISIONS.md`，不在此重复。

## 当前状态

阶段一纯前端垂直切片已完成核心功能、原生 History 干净路径路由（`/` 与 `/friberg`）、GitHub Actions CI、Cloudflare Workers Static Assets 自动部署与全面审查精简优化，线上测试站可正常运行并已验证核心交互：主页 `src/playroom/` 3D 书桌窗景（13,403 三角面、按需阴影与移动端 `512×512` 阴影贴图）、`src/app/` 视图过渡与加载容错、昼夜双态防反色闭环、减弱动效、2D 降级排版、`/assets/*` 不可变长缓存与 `vendor-react`/`vendor-three` 依赖拆包，以及「弗一把」（截止 `singapore-2026`，230 人活跃名录、19 支现役一线队、9 位顶尖主教练、30 位中国战队 Major 选手）均已通过 `npm run check`（8 个测试文件、52 项测试）。

## 最近完成

完成全库多维度审查与按极简原则筛选后的两批针对性修复及性能优化：

- 应用容错、交互修复与线上缓存（`public/_headers`、`vite.config.ts`、`src/app/App.tsx`、`App.module.css`、`src/games/cs-guess/storage.ts`、`ui/SearchBar.tsx`、`SearchBar.module.css`、`Modals.tsx`、`useVisualViewport.ts`、`CsGuessGame.module.css`、`package.json`、`README.md`、`docs/architecture.md`、`docs/game-cs-guess.md`）：新增 `/assets/*` `immutable` 缓存头与 `vendor-react`/`vendor-three` 拆包（直达 `/friberg` 不预加载 Three.js）；补游戏层 `GameErrorBoundary` 与失败清理 `lazyComponentCache`、退出重入早退与仅在过渡期启用 `.gameLayer` `will-change`；输入字号调整为 `16px` 防 iOS Safari 自动放大破坏软键盘适配，`useVisualViewport` 增加浅相等早退；修复 `SearchBar` Tab 穿透/失焦收起/Safari IME 选词回车与激活项边框、修复 `ModalShell` `onClose` 依赖抢焦点与遮罩划选误关、移除 `storage.ts` 写入探针、修正 `.notebook::before` 颗粒层级；对齐 `engines.node` 至 `22.12+` 与文档 UI 现状。
- 3D 渲染精简与交互边界修复（`src/playroom/renderer.ts`、`sceneBuilder.ts`、`index.ts`）：改用 `THREE.PCFShadowMap` 消除 Three.js 0.188 废弃警告；降低微米级装饰与拱窗/叶片冗余分段将全场景三角面由 27,534 降至 13,403（-51.3%）且保留大件圆角外观；关闭钟表指针阴影并移除钟表走字与 `resume()` 的无条件阴影重绘（保留后台上下文恢复标脏）、夜间跳过聚光灯背面搁板阴影更新、收紧日间阴影视锥并在粗指针移动端使用 `512×512` 阴影；修复 `lostpointercapture`、`onContextLost` 交互态清理、多指触控隔离、`resume()` 清理挂起 focus Promise、后台标签时钟守卫及 `reducedMotion` 空转重绘。

## 下一步

1. 线上复验本次精简优化后的真机与桌面表现（含 iOS Safari 软键盘、弹窗交互与缓存头命中）。
2. 选购并绑定正式域名（根域名预留给未来个人主页/博客，游戏站部署于独立子域名，并按需关闭默认 `workers.dev` 地址）。
3. 部署稳定后，推进「弗一把」跨设备房间码联机模式（在同 Workers 项目中接入 Durable Objects 沉淀实时房间底座，供后续第 2 款 3D 桌面棋盘游戏复用）。

未验证：本次新增优化的线上实机验证（包括 iOS Safari 16px 防缩放与软键盘适配、Safari 中文输入法回车保护、`/assets/*` 响应头命中与移动端 `512×512` 阴影观感）；极端强制覆盖全部网页深色的第三方浏览器实验开关仍可能无视 `color-scheme: only light`。

数据与名录已知限制：`Rkzinho` 在 Liquipedia 尚无个人条目与公开生日暂跳过；同步脚本当前抓取 37 支 2021 起高频且近期参赛俱乐部页面以核实 `isOperatingCs2` 与下放阵容，若后续大幅下调 `poolConfig.ts` 战队门槛需同步放宽抓取范围。

## 阻塞项

无。
