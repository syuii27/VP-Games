# 进度

## 记录规则

- 只写当前状态、最近完成、下一步与阻塞项；每次任务结束按提交后成立的项目事实覆盖更新，不追加流水账（经过归版本历史）。
- 不记录提交号、日期、版本同步态或本机瞬时状态，避免推送或换机后文档立即失效。
- 仅在存在未完成工作或残留限制时写明做到哪、还差什么与未验证项；阶段收尾后保持极简。
- 长期结论归所属文档，范围与待定项归 `REQUIREMENTS.md`，放弃的做法与重议条件归 `DECISIONS.md`，不在此重复。

## 当前状态

阶段一纯前端垂直切片与正式部署已完成，站点运行于独立子域名 `https://play.2700027.xyz`（Cloudflare Workers Static Assets 与 Cloudflare DNS，自动 HTTPS，根域名预留给未来个人主页/博客；原生 History 干净路径 `/` 与 `/friberg`，`wrangler.jsonc` 已配置关闭默认 `workers.dev` 与 `preview_urls` 公开地址）：主页 `src/playroom/` 3D 书桌窗景（13,403 三角面、按需阴影与移动端 `512×512` 阴影贴图）、`src/app/` 视图过渡与加载容错、昼夜双态防反色闭环、减弱动效、2D 降级排版、`/assets/*` 不可变长缓存与 `vendor-react`/`vendor-three` 依赖拆包、页签标题（主页 `VP`、游戏页动态切换为游戏名）与暖墙拱窗 SVG 图标，以及「弗一把」（截止 `singapore-2026`，230 人活跃名录、19 支现役一线队、9 位顶尖主教练、30 位中国战队 Major 选手）均已通过 `npm run check`（8 个测试文件、52 项测试）。

## 最近完成

完成正式域名上线、站点标识细节与部署配置收尾（`wrangler.jsonc`、`index.html`、`src/app/App.tsx`、`README.md`）：

- 将 `2700027.xyz` 权威 DNS 接入 Cloudflare，在 `vp-games` 绑定自定义子域名 `play.2700027.xyz` 并确认可访问；在 `wrangler.jsonc` 显式设置 `workers_dev: false` 与 `preview_urls: false` 关闭默认公开测试地址，同时不声明 `routes`，保留在 Cloudflare 控制台独立增删自定义域的灵活性。
- 更新站点图标为暖墙拱窗风格 SVG favicon，默认标题设为 `VP`，进入游戏路由时动态同步为游戏名（如 `弗一把`），并在 `README.md` 补充线上访问地址。

## 下一步

1. 在正式域名 `https://play.2700027.xyz` 下复验线上收口与真机表现（确认旧 `workers.dev` 已停用、`/friberg` 刷新直达、`/assets/*` 缓存头命中、国内直连访问与 iOS Safari 软键盘适配）。
2. 启动阶段二：「弗一把」跨设备房间码联机模式（在同 Workers 项目中接入免费档 Durable Objects SQLite 后端与 WebSocket Hibernation，沉淀可复用的实时房间底座，供后续第 2 款 3D 桌面棋盘游戏复用）。

未验证：`wrangler.jsonc` 关闭 `workers_dev` 与 `preview_urls` 在远程自动部署后的生效结果（需结合 Cloudflare 部署日志与原 `workers.dev` 访问状态核对）；正式域名下的线上实机细项（中国大陆无代理直连访问、iOS Safari 16px 防缩放与软键盘适配、Safari 中文输入法回车保护、`/assets/*` 响应头命中与移动端 `512×512` 阴影观感）；极端强制覆盖全部网页深色的第三方浏览器实验开关仍可能无视 `color-scheme: only light`。

数据与名录已知限制：`Rkzinho` 在 Liquipedia 尚无个人条目与公开生日暂跳过；同步脚本当前抓取 37 支 2021 起高频且近期参赛俱乐部页面以核实 `isOperatingCs2` 与下放阵容，若后续大幅下调 `poolConfig.ts` 战队门槛需同步放宽抓取范围。

## 阻塞项

无。
