# 进度

## 记录规则

- 只写当前状态、最近完成、下一步与阻塞项；每次任务结束按提交后成立的项目事实覆盖更新，不追加流水账（经过归版本历史）。
- 不记录提交号、日期、版本同步态或本机瞬时状态，避免推送或换机后文档立即失效。
- 仅在存在未完成工作或残留限制时写明做到哪、还差什么与未验证项；阶段收尾后保持极简。
- 长期结论归所属文档，范围与待定项归 [docs/requirements.md](requirements.md)，放弃的做法与重议条件归 [docs/decisions.md](decisions.md)，不在此重复。

## 当前状态

阶段一纯前端垂直切片已稳定运行于独立子域名 `https://play.66666657.xyz`（Cloudflare Workers Static Assets + Cloudflare DNS，自动 HTTPS，根域名预留；原生 History 干净路径 `/` 与 `/friberg`，`wrangler.jsonc` 已关闭默认 `workers.dev` 与 `preview_urls`），包含主页 `src/playroom/` 3D 书桌窗景、`src/app/` 视图过渡与加载容错、昼夜双态防反色、减弱动效、2D 降级排版、`/assets/*` 长缓存与依赖拆包，以及「弗一把」（截止 `singapore-2026`，230 人活跃名录、19 支现役一线队、9 位顶尖主教练、30 位中国战队 Major 选手）。

阶段二联机前置验证已就绪：同仓已接入 `wrangler`、`worker/` 入口与通用 SQLite Durable Object 类 `GameRoom`（`migrations` 采用 `new_sqlite_classes: ["GameRoom"]`，`run_worker_first: ["/api/*", "/ws/*"]` 隔离静态资源配额），当前仅承载只读探测端点 `/api/probe`、`/ws/probe`（WebSocket Hibernation + `autoResponse` 免唤醒心跳 + Attachment 检验 + 服务端加载名录冷启耗时统计，全程不写 SQLite 存储）与隐藏动态拆包诊断页 `/__probe`。本地已通过 `npm run check`（9 个测试文件、58 项测试，含前端与 `tsconfig.worker.json` 双类型检查）、`wrangler dev` 端到端实测（本地 workerd 名录冷启 1 ms、单次判定 `< 1 ms`）与 `wrangler deploy --dry-run`（Worker 上传包 450.84 KiB / gzip 45.19 KiB，不含 `zod`）。

## 最近完成

完成阶段二前置目标（最小 WSS + SQLite `GameRoom` 连通性与名录冷启 CPU 探测）：

- 新增 `wrangler` 开发依赖与独立 `tsconfig.worker.json`（与浏览器 DOM 类型隔离，`worker/worker-configuration.d.ts` 由 `cf-typegen` 自动生成并归入 `.gitignore`），升级 `wrangler.jsonc` 启用 `main`、`assets.run_worker_first: ["/api/*", "/ws/*"]` 及 `GameRoom` SQLite Durable Object 迁移。
- 实现 `worker/index.ts`、`worker/room-do.ts`、`worker/probeConfig.ts` 与 `worker/csGuessServerData.ts`：严格校验 `Origin` 白名单并限定固定只读探测槽位（`probe-default` / `probe-apac`），验证 WebSocket Hibernation、`setWebSocketAutoResponse("ping", "pong")`、`serializeAttachment` 与服务端精简名录索引构建。
- 新增隐藏动态拆包页 `src/probe/ProbePage.tsx`（路由 `/__probe`，不加载 Playroom/Three.js 与游戏主包）及本地 Vite `/api`、`/ws` 代理，支持一键对比 `default` vs `apac`、WSS 双路径 RTT、5 分钟保活与手机切后台恢复重连实测并一键复制纯文本报告；补充 `tests/worker-probe.test.ts` 与 `worker/` 静态守卫并同步更新 [docs/architecture.md](architecture.md)。

## 下一步

1. 推送本次提交至远端触发正式域名部署，在中国大陆无代理环境（宽带 + 手机 4G/5G + 微信内置浏览器）访问 `https://play.66666657.xyz/__probe` 实测三网 WSS 建连、RTT（`default` vs `apac`）、5 分钟保活、切后台重连与边缘名录冷启耗时；同时复验阶段一剩余线上细项（旧 `workers.dev` 停用、`/friberg` 刷新直达、`/assets/*` 缓存头命中、iOS Safari 软键盘与中文输入法回车保护）。
2. 待网络基线通过后，正式将阶段二联机架构、房间底座契约与「弗一把」联机玩法规格（2–8 人同题抢先猜中竞速、90s/120s 时限、固定 3/5/7 局 + 数学提前锁冠 + 胜局均步/均时破平、默认昵称可改且本地记住、迟到者脱敏观战与局间上桌）写入文档，随后在 `GameRoom` 原位实现联机底座与「弗一把」联机模式并移除临时探测入口。

未验证：包含 `GameRoom` SQLite DO 迁移的远程自动部署日志与线上生效状态；中国大陆无代理环境直连 `https://play.66666657.xyz/__probe` 的真实边缘节点分布、WSS 握手/RTT（`default` vs `apac`）、5 分钟保活稳定性、手机切后台重连耗时与真实边缘冷启 CPU 耗时；以及阶段一遗留的正式域名实机细项（旧 `workers.dev` 停用、`/friberg` 刷新直达、iOS Safari 16px 防缩放与软键盘适配、Safari 中文输入法回车保护、`/assets/*` 响应头命中、移动端 `512×512` 阴影观感）。极端强制覆盖全部网页深色的第三方浏览器实验开关仍可能无视 `color-scheme: only light`。

数据与名录已知限制：`Rkzinho` 在 Liquipedia 尚无个人条目与公开生日暂跳过；同步脚本当前抓取 37 支 2021 起高频且近期参赛俱乐部页面以核实 `isOperatingCs2` 与下放阵容，若后续大幅下调 `poolConfig.ts` 战队门槛需同步放宽抓取范围。

## 阻塞项

无。
