# 进度

## 记录规则

- 只写当前状态、最近完成、下一步与阻塞项；每次任务结束按提交后成立的项目事实覆盖更新，不追加流水账（经过归版本历史）。
- 不记录提交号、日期、版本同步态或本机瞬时状态，避免推送或换机后文档立即失效。
- 仅在存在未完成工作或残留限制时写明做到哪、还差什么与未验证项；阶段收尾后保持极简。
- 长期结论归所属文档，范围与待定项归 [docs/requirements.md](requirements.md)，放弃的做法与重议条件归 [docs/decisions.md](decisions.md)，不在此重复。

## 当前状态

阶段一纯前端垂直切片已稳定运行于独立子域名 `https://play.66666657.xyz`（Cloudflare Workers Static Assets + Cloudflare DNS，自动 HTTPS，根域名预留；原生 History 干净路径 `/` 与 `/friberg`，`wrangler.jsonc` 已关闭默认 `workers.dev` 与 `preview_urls`），包含主页 `src/playroom/` 3D 书桌窗景、`src/app/` 视图过渡与加载容错、昼夜双态防反色、减弱动效、2D 降级排版、`/assets/*` 长缓存与依赖拆包，以及「弗一把」（截止 `singapore-2026`，230 人活跃名录、19 支现役一线队、9 位顶尖主教练、30 位中国战队 Major 选手）。

阶段二已完成前置线上实机网络基线探测（`GameRoom` SQLite DO 迁移与 230 人名录边缘加载生效）、规格文档定稿、目标 B 共享纯函数联机底座与「弗一把」多人适配器，以及目标 C 正式 `worker/` 服务端 `GameRoom` SQLite Durable Object 宿主与入口限流防线（临时探测端点与 `/__probe` 页面已清理）。本地已通过 `npm run check`（12 个测试文件、71 项测试、前端与 Worker 双类型检查及 Vite 构建）、本地 `wrangler dev` 端到端全链路联测与 `wrangler deploy --dry-run`（Worker 上传包 514.30 KiB / gzip 58.87 KiB，不含 `zod`）。

## 最近完成

完成阶段二目标 C（正式 `GameRoom` SQLite Durable Object 服务端宿主与入口防线上线，清理临时探测代码）：

- 在 `wrangler.jsonc` 新增原生 `ratelimits` 绑定（`ROOM_CREATE_LIMITER` 10 req/60s、`ROOM_ACCESS_LIMITER` 60 req/60s），保持 `assets.run_worker_first: ["/api/*", "/ws/*"]`、`workers_dev: false` 与 `GameRoom` SQLite 迁移。
- 实现正式 `worker/` 模块：`worker/security.ts`（`Origin` 白名单、亚洲 `locationHint: 'apac'` 分流、256-bit 加密令牌与随机源）、`worker/adapters.ts`（isolate 单例服务端游戏适配器表，首期登记 `cs-guess`）、`worker/room-do.ts`（单键 `ctx.storage.kv` 快照、未建房只读 `404` 不写盘、5 秒未鉴权连接淘汰、同 `seatToken` 多标签 `4001` 顶替防竞态、数据集版本漂移清理、按连接独立调用 `buildRoomViewSnapshot` 广播、单 Alarm 多截止调度与 `deleteAll()` 清盘）与 `worker/index.ts`（`POST /api/rooms` 碰撞重试、`GET /api/rooms/:code`、`POST /api/rooms/:code/join`、`GET /ws/rooms/:code`）。
- 干净移除临时 `worker/probeConfig.ts`、`src/probe/`、`/__probe` 路由与 `tests/worker-probe.test.ts`，新增 `tests/worker-security.test.ts` 并同步更新 [docs/architecture.md](architecture.md)。

## 下一步

1. 目标 D：接入 `/room/<code>` 原生 History 路由（直达不加载 Three.js）与「弗一把」联机入口、等待大厅、局内顶部紧凑对手战况带、单局复盘与大局结算界面，完成 `375px` 竖屏、昼夜双态与无音频纯视觉验收。
2. 推送后在正式域名 `https://play.66666657.xyz` 完成多设备真机联机闭环与阶段一遗留线上核对项收口。

未验证：新增 `ratelimits` 绑定与正式 `GameRoom` 服务端在 Cloudflare 远程自动部署后的生效日志（本地 `wrangler dev` 与 `--dry-run` 已验证通过）；目标 D 的前端 `/room/<code>` 路由与联机 UI 尚未实现；国内真实无代理三网环境下的直连 WSS 实测；阶段一遗留的其余正式域名实机细项（旧 `workers.dev` 停用、`/friberg` 刷新直达、iOS Safari 16px 防缩放与软键盘适配、Safari 中文输入法回车保护、`/assets/*` 响应头命中、移动端 `512×512` 阴影观感）；极端强制覆盖全部网页深色的第三方浏览器实验开关仍可能无视 `color-scheme: only light`。

数据与名录已知限制：`Rkzinho` 在 Liquipedia 尚无个人条目与公开生日暂跳过；同步脚本当前抓取 37 支 2021 起高频且近期参赛俱乐部页面以核实 `isOperatingCs2` 与下放阵容，若后续大幅下调 `poolConfig.ts` 战队门槛需同步放宽抓取范围。

## 阻塞项

无。
