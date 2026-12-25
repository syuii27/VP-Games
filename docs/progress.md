# 进度

## 记录规则

- 只写当前状态、最近完成、下一步与阻塞项；每次任务结束按提交后成立的项目事实覆盖更新，不追加流水账（经过归版本历史）。
- 不记录提交号、日期、版本同步态或本机瞬时状态，避免推送或换机后文档立即失效。
- 仅在存在未完成工作或残留限制时写明做到哪、还差什么与未验证项；阶段收尾后保持极简。
- 长期结论归所属文档，范围与待定项归 [docs/requirements.md](requirements.md)，放弃的做法与重议条件归 [docs/decisions.md](decisions.md)，不在此重复。

## 当前状态

阶段一纯前端垂直切片已稳定运行于独立子域名 `https://play.66666657.xyz`（Cloudflare Workers Static Assets + Cloudflare DNS，自动 HTTPS，根域名预留；原生 History 干净路径 `/` 与 `/friberg`，`wrangler.jsonc` 已关闭默认 `workers.dev` 与 `preview_urls`），包含主页 `src/playroom/` 3D 书桌窗景、`src/app/` 视图过渡与加载容错、昼夜双态防反色、减弱动效、2D 降级排版、`/assets/*` 长缓存与依赖拆包，以及「弗一把」（截止 `singapore-2026`，230 人活跃名录、19 支现役一线队、9 位顶尖主教练、30 位中国战队 Major 选手）。

阶段二已完成前置实机网络基线探测（单台 Android 手机 Edge 实测 `GameRoom` SQLite DO 迁移生效，直连 `KIX` 复测 `apac` 45.5ms 优于 `default` 98.2ms、WSS 免唤醒 `ping` 中位 19.2ms、DO 唤醒 `echo` 中位 19.9ms、`attachment=OK`、切后台恢复 214.4ms；全局回国代理绕 `AMS` 仍 100% 建连、零丢包且 128s 零断连）、全部阶段二规范文档定稿，以及目标 B 纯函数联机底座与「弗一把」多人适配器实现（全库已通过 `npm run check`：12 个测试文件、72 项测试、前端与 Worker 双类型检查及 Vite 构建）。当前仓库仍保留临时 `/__probe` 与只读探测 Worker，待目标 C/D 正式接入后移除。

## 最近完成

完成阶段二目标 B（通用房间底座纯函数内核、浏览器 `RoomClient` 与「弗一把」多人适配器及全量单测）：

- 实现 `src/multiplayer/`：`roomCode.ts`（5 位 31 字符去易混码）、`nickname.ts`（1–12 Unicode 码点清洗与默认名）、`protocol.ts`（信封协议、不可恢复关闭码、`GameRoomAdapter` 契约与 4 KiB 消息校验）、`roomCore.ts`（座位/观战上限、迟到者候补、局间清理离线超 20s 僵尸席、大厅 60s / 局间 15s 房主自动移交、幂等 `actionId` 去重、单 Alarm 多截止调度器与剥离 `seatToken` 的统一快照投影）及 `client.ts`（浏览器 `RoomClient`，含 `connId` 代际隔离、首帧 `auth`、22s 心跳保活、`visibilitychange` 恢复与有界指数退避重连）。
- 实现 `src/games/cs-guess/multiplayer/`（`types.ts`、`adapter.ts`、`index.ts`）：复用现有单人引擎判定口径，实现 2–8 人同题抢先猜中竞速、90s/120s 限时、300ms 提交节流、局内放弃不提前亮答案、脱敏色块投影 `projectForViewer`、固定 3/5/7 局配数学提前锁冠、胜局均步/均时破平与跨轮防重题队列保留。
- 将共享纯逻辑纳入 `tsconfig.worker.json` 并在 `tests/style-guard.test.ts` 增加纯净度静态守卫；新增 `tests/multiplayer-core.test.ts`、`tests/multiplayer-client.test.ts` 与 `tests/cs-guess-multiplayer.test.ts` 覆盖并发、防泄漏、锁冠、破平、断线清理、房主移交与过期连接回调隔离。

## 下一步

1. 目标 C：将 `worker/` 从只读探测演进为正式 `GameRoom` SQLite Durable Object 宿主（`POST /api/rooms`、`GET /api/rooms/:code`、`POST /api/rooms/:code/join`、`GET /ws/rooms/:code`、单键 `ctx.storage.kv` 快照、单 Alarm 多截止调度、`deleteAll()` 清盘、入口限流与多标签 `4001` 顶替），移除临时探测端点并用本地 `wrangler dev` 端到端验证。
2. 目标 D：接入 `/room/<code>` 路由（不加载 Three.js）与「弗一把」联机入口、大厅、局内紧凑对手战况带、单局复盘与大局结算界面，移除临时 `/__probe` 页面并完成多端联机验收。

未验证：目标 B 的纯函数内核与 `RoomClient` 尚未接入真实 Cloudflare Workers / `GameRoom` DO（待目标 C 接入并用 `wrangler dev` 及正式域名端到端联测）；国内真实无代理三网环境下的直连 WSS 实测；阶段一遗留的其余正式域名实机细项（旧 `workers.dev` 停用、`/friberg` 刷新直达、iOS Safari 16px 防缩放与软键盘适配、Safari 中文输入法回车保护、`/assets/*` 响应头命中、移动端 `512×512` 阴影观感）；极端强制覆盖全部网页深色的第三方浏览器实验开关仍可能无视 `color-scheme: only light`。

数据与名录已知限制：`Rkzinho` 在 Liquipedia 尚无个人条目与公开生日暂跳过；同步脚本当前抓取 37 支 2021 起高频且近期参赛俱乐部页面以核实 `isOperatingCs2` 与下放阵容，若后续大幅下调 `poolConfig.ts` 战队门槛需同步放宽抓取范围。

## 阻塞项

无。
