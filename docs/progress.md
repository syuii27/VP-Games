# 进度

## 记录规则

- 只写当前状态、最近完成、下一步与阻塞项；每次任务结束按提交后成立的项目事实覆盖更新，不追加流水账（经过归版本历史）。
- 不记录提交号、日期、版本同步态或本机瞬时状态，避免推送或换机后文档立即失效。
- 仅在存在未完成工作或残留限制时写明做到哪、还差什么与未验证项；阶段收尾后保持极简。
- 长期结论归所属文档，范围与待定项归 [docs/requirements.md](requirements.md)，放弃的做法与重议条件归 [docs/decisions.md](decisions.md)，不在此重复。

## 当前状态

阶段一纯前端垂直切片与阶段二房间码联机闭环均已交付上线，并通过 `npm run check`（12 个测试文件、75 项测试、前端与 Worker 双类型检查及 Vite 构建）与 `https://play.66666657.xyz` 线上验证：站点运行于独立子域名 `https://play.66666657.xyz`（Cloudflare Workers Static Assets + 同仓 SQLite Durable Object `GameRoom` + 原生 `ratelimits` 绑定，`workers_dev: false` 与 `preview_urls: false`，`run_worker_first: ["/api/*", "/ws/*"]` 隔离静态资源配额）；前端包含居中校准的 3D 书桌主页、原生 History 干净路径（`/`、`/friberg`、`/room/<code>`，直达 `/friberg` 或 `/room/<code>` 不加载 Three.js）、昼夜双态防反色与无音频纯视觉反馈，以及「弗一把」（截止 `singapore-2026`，230 人活跃名录，支持单人自由随机局与 2–8 人跨设备房间码同题抢先猜中竞速联机）。

## 最近完成

- 完成阶段二全量交付与线上验证：落地可复用跨设备房间码联机底座与「弗一把」2–8 人同题竞速玩法，完成主页/单人/联机多视口与昼夜双态视觉精修、触屏悬停隔离、死代码清理、[README.md](../README.md) 与 4 张 `1024×640` 预览图同步刷新，以及 [tests/style-guard.test.ts](../tests/style-guard.test.ts) 未用 CSS/死导出/文档路径与命令静态守卫。
- 清理 [docs/decisions.md](decisions.md) 中已触发重议并过时的「阶段一不先做多人联机后端」条目，并将「使用 npm 而非 pnpm」标题去除阶段一前缀。

## 下一步

1. 按需规划并启动下一阶段目标（例如第 2 款 3D 桌面棋盘/派对桌游直接复用现有 `GameRoom` 底座与 `src/multiplayer/`，或为「弗一把」扩展题库筛选模式）。

未验证：iOS Safari 真机细项（16px 输入防缩放、中文输入法回车保护与软键盘弹起适配）；国内真实无代理三网环境下的直连 WSS 稳定性与延迟。极端强制覆盖全部网页深色的第三方浏览器实验开关仍可能无视 `color-scheme: only light`。

数据与名录已知限制：`Rkzinho` 在 Liquipedia 尚无个人条目与公开生日暂跳过；同步脚本当前抓取 37 支 2021 起高频且近期参赛俱乐部页面以核实 `isOperatingCs2` 与下放阵容，若后续大幅下调 `poolConfig.ts` 战队门槛需同步放宽抓取范围。

## 阻塞项

无。
