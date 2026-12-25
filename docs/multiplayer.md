# 跨设备房间码联机底座规范

本文件为 `VP` 跨设备实时房间码联机底座（通用协议、服务端权威状态机、单 Durable Object 宿主、鉴权重连与安全清盘边界）的唯一规范来源；工程栈与部署边界见 [docs/architecture.md](architecture.md)，阶段范围与验收见 [docs/requirements.md](requirements.md)，放弃的联机路线见 [docs/decisions.md](decisions.md)，第 1 款游戏联机玩法规则见 [docs/game-cs-guess.md](game-cs-guess.md)。

## 定位与复用目标

- 面向 2–8 人（含观战总计上限 16 人）熟人私有房间码联机，服务第 1 款文字推理游戏「弗一把」，同时为后续第 2 款 3D 桌面棋盘/派对桌游提供可零改动复用的实时房间基础设施。
- 核心契约：服务端强权威裁决、隐藏信息按视角裁剪（View Projection）、免注册房间码直达、移动端切后台无感重连、同仓 Cloudflare Workers Free Plan 零固定成本运行。

## 分层架构与模块边界

```text
src/multiplayer/                 # 纯 TS（零 DOM、零 Cloudflare API），浏览器与 Worker 共用
  ├── protocol.ts                # 通用信封消息、错误码、关闭码、房间配置与状态类型
  ├── roomCode.ts                # 5 位房间码生成、归一化与格式校验
  ├── nickname.ts                # 昵称清洗（1–12 Unicode 码点）、本地持久化键与默认名规则
  ├── roomCore.ts                # 通用房间壳层纯状态机（座位、观战席、房主移交、离线清理、幂等）
  └── client.ts                  # 浏览器专用连接管理器（connId 代际隔离、心跳、指数退避重连）

src/games/<game-id>/multiplayer/ # 每款联机游戏独立实现的纯函数适配器（零 I/O）
  ├── types.ts                   # FullState（完整真相）、ViewerState（脱敏投影）、Action、Settings
  └── adapter.ts                 # 实现 GameRoomAdapter 契约

worker/                          # 极薄 Cloudflare Workers + Durable Object I/O 壳层
  ├── index.ts                   # 入口：Origin 校验、限流、建房/探房 HTTP、WSS 升级、ASSETS 兜底
  ├── room-do.ts                 # 单一通用 GameRoom Durable Object（按 gameId 分派适配器）
  └── adapters.ts                # 服务端游戏适配器登记表
```

核心隔离红线：

- **单一对外投影出口**：服务端禁止把 `FullState` 直接序列化广播；一切发往客户端的局内数据必须经由 `adapter.projectForViewer(fullState, viewerId)` 裁剪后下发，确保秘密目标、对手暗牌或未公开猜测绝不泄露。
- **单 DO 类承载多游戏**：全站共用唯一 `GameRoom` SQLite Durable Object 类（`migrations` 为 `new_sqlite_classes: ["GameRoom"]`），通过房间元信息 `gameId` 路由到对应适配器；后续接入第 2 款 3D 桌游仅需新增适配器并在 `worker/adapters.ts` 登记。
- **平台可迁移性**：`src/multiplayer/`（除浏览器 `client.ts`）与 `src/games/<id>/multiplayer/` 不导入任何 `cloudflare:*` 或浏览器 DOM API，可全部在纯 Node Vitest 下单测，且必要时仅替换 `worker/` 壳层即可迁出 Cloudflare。

## 房间码、路由与入口防线

- **房间码格式**：5 位去易混字符大写字母数字（剔除 `0`、`O`、`1`、`I`、`L`，共 31 字符集，约 2,860 万空间）；用户输入与路径 `/room/<code>` 均自动去空白并转大写校验。
- **无中心注册表建房**：`POST /api/rooms` 生成随机 5 位码后调用对应 `idFromName(code)` DO 初始化；若该 DO 已有未过期房间则返回 `409`，入口自动换码重试（最多 3 次），无全局单点瓶颈。
- **地域就近放置**：建房首次获取 DO stub 时，若创建者 `request.cf.continent === 'AS'`（或无法判定时面向主要东亚用户群）传 `{ locationHint: 'apac' }`，其余大洲走默认就近创建者。
- **静态资源零配额消耗**：`wrangler.jsonc` 保持 `assets.run_worker_first: ["/api/*", "/ws/*"]`，`/`、`/<slug>`、`/room/<code>` 与 `/assets/*` 均由 Static Assets 直接返回，不触达 Worker 且命中 `public/_headers` 长缓存。
- **入口安全防线**：
  - 所有 `/api/*` 与 `/ws/*` 校验 `Origin` 白名单（正式站 `https://play.66666657.xyz` 与本地开发源）；WebSocket 升级强制要求携带合法 `Origin`，缺失或跨站一律返回 `403`。
  - 入口 Worker 在触达 DO 前先做房间码正则与请求体长度校验（单条 WS 消息上限 `4 KiB`），并接入 Cloudflare Workers Rate Limiting（按客户端 IP 限制建房与建连频率）。
  - 加入不存在的房间时，DO 仅同步调用 `ctx.storage.kv.get('room')`，返回 `undefined` 后直接回 `404`，严禁执行任何存储写入或设置 Alarm。

## 身份鉴权、状态同步与移动端重连

- **无账号双令牌**：
  - 玩家首次加入房间（`POST /api/rooms/:code/join` 或建房响应）时，服务端签发公开 `playerId` 与高熵私密 `seatToken`。
  - 前端按房间码将 `{ playerId, seatToken }` 存入 `sessionStorage`（键 `vp:room:session:<CODE>`），刷新页面或切后台恢复后自动认领原座位；`seatToken` 禁止出现在 URL 查询参数中。
  - WebSocket 建连后首帧发送 `{ type: 'auth', seatToken, protocolVersion, dataAsOf }`；未在 5 秒内完成认证的连接由服务端主动关闭。
- **版本与数据集一致性**：
  - 协议握手同时核验 `protocolVersion` 与游戏数据集版本（如「弗一把」的 `dataAsOf`）。前端版本落后时服务端返回专用关闭码 `4009` 引导刷新；Worker 发布新数据集后若 DO 内持久化旧局 `dataAsOf` 已过期，干净结束旧局并提示刷新重开。
- **全量裁剪快照与幂等**：
  - 房间每次权威状态变更递增单调版本号 `rev`；鉴权成功、重连恢复或状态推进时，直接向每个连接推送其专属的完整裁剪快照（单场规模约数 KB），避免增量 Patch 分叉。
  - 每次业务动作附带客户端生成的 `actionId`，服务端保留近期 `actionId` 去重窗口，弱网重传不重复扣步也不误报冲突。
- **心跳保活与代际安全重连**：
  - DO 构造时配置 `ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))`；客户端每 22 秒发 `'ping'`（8 秒超时判死连），边缘直接回 `'pong'`，不唤醒 DO、不计 Duration 与请求配额。
  - 客户端维护单调递增的连接代际号 `connId`：新建连接前递增 `connId` 并主动关闭旧 socket，所有事件回调忽略非当前 `connId` 的过期事件，避免切后台重连产生幽灵断连循环。
  - 同一 `seatToken` 从新标签页连入时，服务端顶替旧连接并以 `4001` 关闭旧 socket；前端收到不可恢复关闭码（`4000` 房间不存在、`4001` 异地顶替、`4003` 房间已满或拒绝、`4009` 版本过期、`4010` 房间已销毁）时停止自动重连，可恢复断连采用指数退避加抖动（1s 起步，上限 15s，最多自动重试 8 次后转手动按钮）。
  - 监听 `document.visibilityState === 'visible'` 与 `online` 事件，切回前台时若连接已断立即重连，仍打开则发即时心跳探活。

## 通用房间策略与存储回收

- **昵称**：优先读取本地 `localStorage` 键 `vp:mp:nickname:v1`；未设置时由服务端按入房顺序分配默认名（`玩家 1`、`玩家 2`……）。大厅与局间可修改（1–12 个 Unicode 码点，清洗首尾与连续空白及控制/零宽字符），局内锁定；允许同房重名，由内部 `playerId` 与界面序号/功能色徽记区分。
- **席位与迟到者**：参赛席上限由游戏适配器声明（默认 8 人），观战/候补席上限 8 人（单房总连接上限 16 人）。开局后锁定参赛席，新入房者进入候补席观看脱敏进度，局间若参赛席未满可一键上桌；参赛者亦可局间暂离观战。
- **离线宽限、僵尸席与房主移交**：
  - 局内被动断线（切后台/弱网）保留座位与局内进度至本局结束，不设 30 秒断线判负。
  - 局间房主点击开下一局时，已在结算页离线超过 20 秒的参赛席成员自动降入候补席，避免离线僵尸号拖住全房倒计时；本人回来后可在下一次局间一键重新上桌。
  - 主动点击「离开房间」立即释放席位。
  - 房主主动退房、大厅离线超 60 秒或结算页离线超 15 秒时，自动按入座顺序将房主权移交给下一位在线参赛者（若无则顺延至在线候补），局内短暂离线不立刻换房主。
- **单键快照存储与彻底清盘**：
  - 仅在权威状态变更时通过 `ctx.storage.kv.put('room', snapshot)` 写入单键（1 次变更 = 1 行 SQLite 写入），在线态、连接元数据存于内存与 `ws.serializeAttachment`（上限 16 KiB）不落盘。
  - DO 仅有一个 Alarm 槽位，`room-do.ts` 统一维护多截止时间调度器（取当前局倒计时、房主移交、全员离线 5 分钟、大厅/结算 30 分钟空闲、房间最长 4 小时存活中的最早时间戳写入 Alarm）。房间销毁时关闭全部连接并显式调用 `await ctx.storage.deleteAll()` 彻底清空 SQLite 存储与元数据。

## Free Plan 运行边界与后续扩展预留

- **10 ms CPU 边界**：服务端游戏静态数据（如名录与索引）按 isolate 顶层单例懒构建，跳过前端展示与搜索专用预处理；不做高耗时服务端 AI 搜索计算。
- **3D 桌游高频瞬态扩展位**：协议信封预留两类上行通道——权威落盘通道 `action`（写快照、递增 `rev`）与瞬态不落盘通道 `ephemeral`（如未来第 2 款 3D 桌游的棋子悬停/指针预览，仅校验节流后内存扇出，不写 SQLite 避免消耗 100k/日写行配额）；第 1 款「弗一把」不启用 `ephemeral`。
