# 进度

## 记录规则

- 只写当前状态、最近完成、下一步与阻塞项；每次任务结束按提交后成立的项目事实覆盖更新，不追加流水账（经过归版本历史）。
- 不记录提交号、日期、版本同步态或本机瞬时状态，避免推送或换机后文档立即失效。
- 仅在存在未完成工作或残留限制时写明做到哪、还差什么与未验证项；阶段收尾后保持极简。
- 长期结论归所属文档，范围与待定项归 [docs/requirements.md](requirements.md)，放弃的做法与重议条件归 [docs/decisions.md](decisions.md)，不在此重复。

## 当前状态

阶段一纯前端垂直切片已稳定运行于独立子域名 `https://play.66666657.xyz`（Cloudflare Workers Static Assets + Cloudflare DNS，自动 HTTPS，根域名预留；原生 History 干净路径 `/` 与 `/friberg`，`wrangler.jsonc` 已关闭默认 `workers.dev` 与 `preview_urls`），包含主页 `src/playroom/` 3D 书桌窗景、`src/app/` 视图过渡与加载容错、昼夜双态防反色、减弱动效、2D 降级排版、`/assets/*` 长缓存与依赖拆包，以及「弗一把」（截止 `singapore-2026`，230 人活跃名录、19 支现役一线队、9 位顶尖主教练、30 位中国战队 Major 选手）。

阶段二前置线上探测与全部联机规格定稿已完成：`https://play.66666657.xyz/__probe` 已由单台 Android 手机 Edge 实机验证通过（`GameRoom` SQLite DO 迁移与 230 人名录边缘加载生效；直连 `KIX` 复测 `apac` 45.5ms 显著优于 `default` 98.2ms、WSS 免唤醒 `ping` 中位 19.2ms、DO 唤醒 `echo` 中位 19.9ms、`attachment=OK`、切后台恢复 214.4ms；全局回国代理绕 `AMS` 链路下 WSS 仍 100% 建连、10/10 与 5/5 零丢包且连续 128s 零断连）。现已定稿 [docs/multiplayer.md](multiplayer.md) 通用房间底座规范并同步更新整套项目文档，当前仓库仍保留临时 `/__probe` 与只读探测 Worker，待目标 C/D 正式联机上线后移除。

## 最近完成

完成阶段二目标 A（联机底座与「弗一把」联机模式规格及决策文档定稿）：

- 新建 [docs/multiplayer.md](multiplayer.md) 并在 [AGENTS.md](../AGENTS.md) 与 [README.md](../README.md) 登记，明确 `src/multiplayer/`、`src/games/<id>/multiplayer/`、`worker/` 三层边界、单 DO 类 `GameRoom`、单一对外投影出口 `projectForViewer`、5 位房间码与入口安全防线、无账号双令牌、`connId` 代际安全重连、22s 免唤醒心跳、单 Alarm 多截止调度与 `deleteAll()` 清盘策略。
- 更新 [docs/game-cs-guess.md](game-cs-guess.md) 补齐「弗一把」2–8 人同题抢先猜中竞速规则（90s/120s 时限、固定 3/5/7 局配数学提前锁冠、胜局均步/均时破平、局内放弃不提前亮答案、迟到者脱敏观战与局间上桌、局间清理离线超 20s 僵尸席与单人统计隔离）。
- 同步更新 [docs/requirements.md](requirements.md) 切换阶段二范围与验收标准、更新 [docs/architecture.md](architecture.md) 补齐联机目录与存储键名、更新 [docs/decisions.md](decisions.md) 记录放弃的联机技术路线与赛制取舍。

## 下一步

1. 目标 B：实现 `src/multiplayer/` 通用协议、纯函数房间壳层状态机、代际安全 `RoomClient` 与 `src/games/cs-guess/multiplayer/` 适配器（含脱敏视角投影），在纯 Node Vitest 中覆盖全部并发、防泄漏、锁冠、平分、断线清理与房主移交边界。
2. 目标 C：将 `worker/` 从只读探测演进为正式 `GameRoom` SQLite DO 宿主（单键快照、单 Alarm 多截止调度、`deleteAll()` 清盘、限流），并移除临时探测端点。
3. 目标 D：接入 `/room/<code>` 路由（不加载 Three.js）与「弗一把」联机大厅、局内紧凑对手战况带、单局复盘与大局结算界面，移除临时 `/__probe` 页面并完成多端联机验收。

未验证：国内真实无代理三网环境下的直连 WSS 实测（当前线上探测适用范围为单台 Android 手机直连 `KIX` 与经全局回国代理绕 `AMS` 链路）；阶段一遗留的其余正式域名实机细项（旧 `workers.dev` 停用、`/friberg` 刷新直达、iOS Safari 16px 防缩放与软键盘适配、Safari 中文输入法回车保护、`/assets/*` 响应头命中、移动端 `512×512` 阴影观感）；极端强制覆盖全部网页深色的第三方浏览器实验开关仍可能无视 `color-scheme: only light`。

数据与名录已知限制：`Rkzinho` 在 Liquipedia 尚无个人条目与公开生日暂跳过；同步脚本当前抓取 37 支 2021 起高频且近期参赛俱乐部页面以核实 `isOperatingCs2` 与下放阵容，若后续大幅下调 `poolConfig.ts` 战队门槛需同步放宽抓取范围。

## 阻塞项

无。
