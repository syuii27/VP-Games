# 进度

## 记录规则

- 只写当前状态、最近完成、下一步与阻塞项；每次任务结束按提交后成立的项目事实覆盖更新，不追加流水账（经过归版本历史）。
- 不记录提交号、日期、版本同步态或本机瞬时状态，避免推送或换机后文档立即失效。
- 仅在存在未完成工作或残留限制时写明做到哪、还差什么与未验证项；阶段收尾后保持极简。
- 长期结论归所属文档，范围与待定项归 [docs/requirements.md](requirements.md)，放弃的做法与重议条件归 [docs/decisions.md](decisions.md)，不在此重复。

## 当前状态

阶段一纯前端垂直切片与正式部署已完成，站点运行于独立子域名 `https://play.66666657.xyz`（Cloudflare Workers Static Assets 与 Cloudflare DNS，自动 HTTPS，根域名预留给未来个人主页/博客；原生 History 干净路径 `/` 与 `/friberg`，`wrangler.jsonc` 已配置关闭默认 `workers.dev` 与 `preview_urls` 公开地址）：主页 `src/playroom/` 3D 书桌窗景（13,403 三角面、按需阴影与移动端 `512×512` 阴影贴图）、`src/app/` 视图过渡与加载容错、昼夜双态防反色闭环、减弱动效、2D 降级排版、`/assets/*` 不可变长缓存与 `vendor-react`/`vendor-three` 依赖拆包、页签标题（主页 `VP`、游戏页动态切换为游戏名）与暖墙拱窗 SVG 图标，以及「弗一把」（截止 `singapore-2026`，230 人活跃名录、19 支现役一线队、9 位顶尖主教练、30 位中国战队 Major 选手）均已通过 `npm run check`（8 个测试文件、52 项测试）。

## 最近完成

完成项目文档体系与根目录层级整理（`README.md`、`AGENTS.md`、`docs/`、`docs/images/`）：

- 将 `REQUIREMENTS.md`、`DECISIONS.md`、`PROGRESS.md` 统一迁入 `docs/` 并按小写连字符命名（`docs/requirements.md`、`docs/decisions.md`、`docs/progress.md`），在 `AGENTS.md` 明确登记根目录元文件、`docs/` 命名规则与 `docs/images/` 配图目录，保留 `vitest.config.ts` 独立以隔离纯 Node 单测与生产构建配置。
- 重写 `README.md` 聚焦项目本身（在线入口、3 张同画幅 `1280×800` 实机预览图、面向玩家的特点、精简本地运行命令、文档导航与开源/数据许可证），并将 `docs/game-cs-guess.md` 超长名录字段与 5 层规则结构化为表格、补齐 `docs/architecture.md` 部署与缓存契约、全库文档交叉引用升级为可点击相对链接。

## 下一步

1. 在正式域名 `https://play.66666657.xyz` 下复验剩余实机与部署收口项（确认旧 `workers.dev` 停用、`/friberg` 刷新直达、`/assets/*` 缓存头命中、国内直连访问与 iOS Safari 软键盘适配）。
2. 启动阶段二：「弗一把」跨设备房间码联机模式（在同 Workers 项目中接入免费档 Durable Objects SQLite 后端与 WebSocket Hibernation，沉淀可复用的实时房间底座，供后续第 2 款 3D 桌面棋盘游戏复用）。

未验证：`wrangler.jsonc` 关闭 `workers_dev` 与 `preview_urls` 在远程自动部署后的生效结果（需结合 Cloudflare 部署日志与原 `workers.dev` 访问状态核对）；正式域名下的其余实机细项（中国大陆无代理直连访问、`/friberg` 刷新直达、iOS Safari 16px 防缩放与软键盘适配、Safari 中文输入法回车保护、`/assets/*` 响应头命中与移动端 `512×512` 阴影观感）；极端强制覆盖全部网页深色的第三方浏览器实验开关仍可能无视 `color-scheme: only light`。

数据与名录已知限制：`Rkzinho` 在 Liquipedia 尚无个人条目与公开生日暂跳过；同步脚本当前抓取 37 支 2021 起高频且近期参赛俱乐部页面以核实 `isOperatingCs2` 与下放阵容，若后续大幅下调 `poolConfig.ts` 战队门槛需同步放宽抓取范围。

## 阻塞项

无。
