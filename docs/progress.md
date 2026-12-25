# 进度

## 记录规则

- 只写当前状态、最近完成、下一步与阻塞项；每次任务结束按提交后成立的项目事实覆盖更新，不追加流水账（经过归版本历史）。
- 不记录提交号、日期、版本同步态或本机瞬时状态，避免推送或换机后文档立即失效。
- 仅在存在未完成工作或残留限制时写明做到哪、还差什么与未验证项；阶段收尾后保持极简。
- 长期结论归所属文档，范围与待定项归 [docs/requirements.md](requirements.md)，放弃的做法与重议条件归 [docs/decisions.md](decisions.md)，不在此重复。

## 当前状态

阶段一纯前端垂直切片与阶段二联机代码实现（目标 A–D）均已完成并本地通过 `npm run check`（12 个测试文件、75 项测试、前端与 Worker 双类型检查及 Vite 构建）与本地 `wrangler dev` 端到端全链路联测：站点运行于独立子域名 `https://play.66666657.xyz`（Cloudflare Workers Static Assets + 同仓 SQLite Durable Object `GameRoom` + 原生 `ratelimits` 绑定，`workers_dev: false` 与 `preview_urls: false`，`run_worker_first: ["/api/*", "/ws/*"]` 隔离静态资源配额）；前端包含 3D 书桌主页、原生 History 干净路径（`/`、`/friberg`、`/room/<code>`，直达 `/friberg` 或 `/room/<code>` 不加载 Three.js）、昼夜双态防反色与无音频纯视觉反馈、以及「弗一把」（截止 `singapore-2026`，230 人活跃名录，支持单人自由随机局与 2–8 人跨设备房间码同题抢先猜中竞速联机）。

## 最近完成

完成阶段二目标 D（`/room/<code>` 路由直达与「弗一把」完整联机界面）、实机视觉精修，以及全局文档/预览图与死代码防漂移守卫建设：

- 升级 [src/app/router.ts](../src/app/router.ts)、[src/games/registry.ts](../src/games/registry.ts) 与 [src/app/App.tsx](../src/app/App.tsx) 支持 `/room/<code>` 原生路由：直达邀请链接时按 `GET /api/rooms/:code` 识别游戏并按需加载对应游戏块，绝不拉取 Three.js 与 3D 主页；游戏内建房或入房零卸载平滑切入房间路径。
- 扩展 [src/games/cs-guess/ui/SearchBar.tsx](../src/games/cs-guess/ui/SearchBar.tsx) 复用既有搜索、消歧与软键盘适配能力，新增 `MultiplayerEntryModal.tsx`（创建房间可选 90s/120s 与 3/5/7 局、输入 5 位房间码加入与本地记住昵称）与 `MultiplayerRoom.tsx` / `MultiplayerRoom.module.css`（直达入房卡、等待大厅、1–8 号灰度可辨功能色徽记、服务端时钟校准静音倒计时、局内顶部单行紧凑对手战况带与可展开色块矩阵抽屉、迟到者脱敏观战与局间上桌、单局目标复盘与展开所猜选手明细、大局终局颁奖卡与同码再来一轮、柔和重连条与防窄屏溢出顶栏布局）。
- 补充 `/room/<code>` 路由测试至 `tests/router.test.ts`，并通过 `npm run check` 与本地 `wrangler dev` 全链路验证（含 `/room/AB2CD` 静态回退与完整双人建房/鉴权/4001 顶替/防泄漏放弃/清盘）。
- 根据实机视觉复核并用内置浏览器（`369×674` / `375×812` / `390×844` / `540×844` / `840×844` / `1280×800` 视口，日/夜双态）逐页截图巡检与复验，彻底打磨主页、单人与联机界面一致性：抽出 [src/styles/icons.ts](../src/styles/icons.ts) 作为全站共用光学居中太阳/月亮/右箭头几何单一来源；统一主页顶栏将 `VP | Virtual Playroom` 与无框 `40×40` 昼夜按钮对齐到同一中轴线（手机 `centerY = 28px` 与局内顶栏一致、桌面 `1280×800` 下 `centerY = 36px` 并同步放大字号与边距），并将书桌入口标签改造为与顶部 `VP` 同源的无底无框印刷体标示 `弗一把 >`（去掉白底方框与小红点，配光学居中右箭头、夜间轻底影可读保障并校准 3D 锚点留出书签下方呼吸距离），同时统一居中校准 3D 书桌核心物件（拱窗、搁板、盆栽、台灯与聚光落点、手账本）并略放宽安全构图宽度，使竖屏与横屏左右留白均衡、无贴边裁切，并为全站交互按钮补齐 `@media (hover: hover)` 隔离消除触屏点击后 `:hover` 底色粘滞；单人页移除顶栏「战绩」与重复的「联机」图标，顶栏收口为永久左 2 右 2 对称布局（主页/昼夜 ｜ 弗一把 ｜ 玩法/重开，全尺寸 `40×40` 触控区、水平中心误差 `0px`），仅在单人 0 步空盘面图例下方展示轻量「联机对战」按钮（预留未来题库模式位），并移除 `StatsModal` 分布图弹窗、保留底层轻量计数及结算卡底部同色阶单行累计记录；将单人与联机未猜中/流局结算的眼睛图标替换为同尺寸 `22×22` 中性横杠印章（改用 `--slot-border` 中性边框），并按统一光学质心居中原则对齐全站全部图标（含 `IconCheck` 与 `IconMoon`）；联机顶栏统一居中「弗一把」标题，全页改为单层扁平手账分节与细分割线（消除框中框），选中胶囊改用单层 `1.5px` 锐利描边（消除圆角重影）；修复 `lobby` 主按钮拉伸、`match_end` Hero 撞行及 `round_end`/`match_end` 底部按钮横向溢出（改为与单人结算同源的满宽主按钮 + 二等分次按钮双行结构，实测零横向溢出）；修正 1–8 号印章 `1px` 边框与数字光学居中；消除结算页重复提示条、精简表单冗余小字并将联机规则归入统一 `RulesModal`；联机入口弹窗复用 `ModalShell` 修复移动端软键盘弹起触发视口重渲染抢焦导致输入法闪退的缺陷，并将昵称/房间码占位符统一为 `disabled-text` 弱化色与「例如：friberg」/「输入 5 位房间码」示例文案；重构局内对手战况带（去除本人冗余项与观战重复条，按 2–8 人与视口宽度自适应切换色块/昵称/紧凑步数及窄屏 `+N` 汇总，并统一 `30px` 高度，实测 2/3/4/6/8 人零横向溢出）。
- 完成全仓文档与代码卫生审计及长效防漂移机制：更新 [README.md](../README.md) 文案、本地命令（补充 `npm run dev:worker`）与 2×2 预览区，基于现行实现重新截取并替换 `docs/images/preview-home-day.png`、`docs/images/preview-home-night.png`、`docs/images/preview-friberg.png` 并新增 `docs/images/preview-multiplayer.png`（统一 `1024×640`）；同步修正 [docs/game-cs-guess.md](game-cs-guess.md) 中过时的联机顶栏房间码表述；删除 [src/playroom/renderer.ts](../src/playroom/renderer.ts) 中未引用的死函数 `isWebGLAvailable` 并收紧 5 处仅文件内使用的导出；在 [tests/style-guard.test.ts](../tests/style-guard.test.ts) 新增 3 项静态守卫（未用 CSS Module 类、孤立源码文件与未引用值导出、Markdown 断链/无效仓内路径/无效 `npm run` 命令/未登记文档/孤立预览图）随 `npm run check` 自动运行，并在 [AGENTS.md](../AGENTS.md) 补充面向可见外观与文档语义一致性的收尾同步核对规则。

## 下一步

1. 推送阶段二提交至远端触发 Cloudflare Workers 自动部署，核查包含 `ratelimits` 绑定与正式 `GameRoom` DO 的线上部署日志。
2. 在正式域名 `https://play.66666657.xyz` 进行双设备（桌面 + 手机 / 微信内置浏览器）真机联机验收，覆盖微信发 `/room/<code>` 链接入房、2 人以上同题竞速、切后台自动重连、房主移交、单局与大局结算、单人统计零污染以及 `375px` 竖屏与 iOS Safari 软键盘适配；顺手收口阶段一遗留的线上核对项。
3. 阶段二线上验收收口后，按需启动第 2 款 3D 桌面棋盘/派对桌游（直接复用现有 `GameRoom` 底座与 `src/multiplayer/`）。

未验证：阶段二完整提交推送至远端后的 Cloudflare 自动部署生效结果（含 `ratelimits` 绑定在 Workers Free Plan 的线上行为）；正式域名 `https://play.66666657.xyz` 下的双设备真机联机完整闭环（微信分享 `/room/<code>`、联机 375px 竖屏与软键盘适配、切后台重连恢复、房主移交、大局结算与单人统计隔离）；国内真实无代理三网环境下的直连 WSS 实测；以及阶段一遗留的线上实机细项（旧 `workers.dev` 停用、`/friberg` 刷新直达、iOS Safari 16px 防缩放、Safari 中文输入法回车保护、`/assets/*` 缓存头命中、移动端 `512×512` 阴影观感）。极端强制覆盖全部网页深色的第三方浏览器实验开关仍可能无视 `color-scheme: only light`。

数据与名录已知限制：`Rkzinho` 在 Liquipedia 尚无个人条目与公开生日暂跳过；同步脚本当前抓取 37 支 2021 起高频且近期参赛俱乐部页面以核实 `isOperatingCs2` 与下放阵容，若后续大幅下调 `poolConfig.ts` 战队门槛需同步放宽抓取范围。

## 阻塞项

无。
