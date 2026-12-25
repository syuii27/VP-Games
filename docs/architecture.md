# 前端与同仓 Worker 架构

本文件只写技术栈、模块边界与契约；安装与命令见 [README.md](../README.md)，范围与验收见 [docs/requirements.md](requirements.md)，视觉与动效规则见 [docs/style-guide.md](style-guide.md)，第 1 款游戏规则与名录字段见 [docs/game-cs-guess.md](game-cs-guess.md)，跨设备房间码联机底座见 [docs/multiplayer.md](multiplayer.md)，放弃的方案见 [docs/decisions.md](decisions.md)。

## 技术栈

- Vite：静态纯前端构建与开发服务器，零后端即可部署。
- TypeScript：开启 `strict` 与 `noUncheckedIndexedAccess`，让名录索引与可选字段的空值在编译期暴露。
- React：承载壳层、共用界面与 2D 游戏界面（候选搜索、对照表、结算与统计等状态较多的 UI）。
- CSS Modules：Vite 内置，零额外依赖；颜色、时长与曲线只通过语义 CSS 变量引用。
- Three.js（原生，锁定 minor 版本）：主页 3D 场景，各 minor 版本之间常有破坏性变更，升级需单独验证。
- Vitest：引擎单测、名录校验与静态守卫，运行于 node 环境。
- Zod：名录 schema 与 TS 类型的单一来源（`z.infer`），只在测试与校验中运行；应用代码与 Worker 代码只做 `import type`，Zod 不进浏览器与 Worker 运行时包。
- Wrangler：本地 Cloudflare Workers / Durable Objects 开发运行（`dev:worker`）与运行时类型生成（`cf-typegen`），仅作开发依赖。
- npm 与 `package-lock.json`：Node.js 版本下限写在 `package.json` 的 `engines`，由 Vite 与 Vitest 共同决定（当前为 `22.12+`，根目录 `.nvmrc` 指定 `22`）。

## 目录

- `docs/`：项目规范、需求、进度、决策文档与 `docs/images/` 预览图。
- `src/app/`：入口、原生 History 视图切换、页签标题同步、游戏加载错误边界与主页和游戏之间的过渡及焦点编排。
- `src/styles/`：`tokens.ts`（语义 Token、动效与灯光的单一来源）、`theme.ts`（昼夜状态管理、持久化与订阅）、`motion.ts`（减少动效订阅）与全局样式。
- `src/playroom/`：主页 Three.js 场景，包括程序化几何、灯光、拾取、入口物件与占位物件。
- `src/multiplayer/`：跨设备房间码联机底座的共享协议、纯函数房间壳层状态机与浏览器连接管理器（详见 [docs/multiplayer.md](multiplayer.md)）。
- `src/probe/`：阶段二联机正式 UI 接入前保留的临时网络基线探测页面（按 `/__probe` 隐藏路径动态拆包加载，正式联机上线后移除）。
- `src/games/registry.ts`：游戏登记表。
- `src/games/cs-guess/`：`engine/`（单人纯逻辑）、`multiplayer/`（联机纯状态机与视角投影适配器）、`data/`（名录 JSON）、`schema.ts`（Zod schema 与导出类型）、`poolConfig.ts`（5 层筛选可调参数）、`storage.ts`（本地存储与会话内存降级适配）、`ui/`（2D 纸面单人与联机界面）。
- `worker/`：Cloudflare Workers 入口（`index.ts`）、通用房间 SQLite Durable Object（`room-do.ts` 导出 `GameRoom`）、服务端共享协议配置与只读名录索引；使用独立 `tsconfig.worker.json` 与浏览器 DOM 类型隔离，由 `wrangler types` 生成的 `worker/worker-configuration.d.ts` 归入 `.gitignore`。
- `tests/`：Vitest 测试；`tests/data/` 为名录校验，`validate:data` 即运行 `vitest run tests/data`，不另设校验脚本。
- `tools/cs-guess-sync/`：离线名录同步工具与种子配置，从 Liquipedia MediaWiki API 限速拉取并生成 `src/games/cs-guess/data/`（不进入前端运行时打包，API 原始响应缓存于 `tmp/liquipedia-cache/`）。
- `public/`：存放不经打包的静态部署文件（当前为 `_headers`，配置 `/assets/*` 长缓存）。
- `.github/workflows/ci.yml`、`.nvmrc`、`wrangler.jsonc`、`tsconfig.worker.json`：CI 检查工作流、Node 22 版本锁定、Cloudflare Workers Static Assets 与 Durable Objects 部署配置及 Worker 类型检查配置。
- `.gitignore` 需忽略 `node_modules/`、`dist/`、`coverage/`、`.wrangler/` 与 `worker/worker-configuration.d.ts`。

## 依赖方向与契约

- playroom 只读 registry，不 import 任何游戏模块；占位物件属于 playroom 内部，不进 registry。
- 游戏模块不 import playroom。
- engine 为纯函数，当前日期 `now` 与随机源 `rng` 由调用方注入，不接触 React、DOM 与 `localStorage`。
- registry 每项含：`id`、`slug`（URL 路径段）、展示名、主页入口物件标识、`load: () => import(...)`；`load` 返回的默认导出为 React 组件，接收 `onExit` 回调（联机直达路由由壳层按房间信息动态挂载对应联机视图，不破坏既有单人入口）。
- playroom 对外暴露挂载、暂停、恢复、`focusOn(entryId): Promise<void>`、`setTheme(theme)` 与卸载，并通过 `onEnter(gameId)` 通知入口被触发；app 负责编排镜头推近、切入 2D 纸面与返回主页的重叠阻尼过渡。
- 联机纯逻辑隔离：`src/multiplayer/`（除浏览器 `client.ts`）与 `src/games/<id>/multiplayer/` 为纯函数模块，由前端与 `worker/` 共用；静态守卫确保 `worker/` 不导入 `zod`、React 或浏览器 DOM 全局对象。详细协议与宿主契约见 [docs/multiplayer.md](multiplayer.md)。

## Token 与动效单一来源

- `src/styles/tokens.ts` 导出昼夜两套 `Record<TokenName, string>`，由类型强制两套键名一致、成对存在；同一文件导出动效时长与曲线，以及昼夜灯光预设（光源形态、方向、颜色与强度）。
- 启动时在 React 首次渲染前，把当前主题与动效写成 `:root` 上的 CSS 变量（如 `--env-backdrop`）；Three.js 材质与灯光直接读取同一对象，不从 CSS 回读。
- `prefers-reduced-motion` 由单一 motion 模块读取，CSS 与 3D 共用其结果；3D 渲染循环中的阻尼使用 `THREE.MathUtils.damp`。
- Vitest 静态守卫扫描 `src/`，`tokens.ts` 之外出现十六进制色值或 `#000` 即失败。
- renderer 使用 sRGB 输出，色调映射为 `NoToneMapping` 或 `NeutralToneMapping`。限制：受光照影响，3D 表面观感与同名 Token 的 CSS 平涂色不会完全一致。

## WebGL 生命周期与降级

- renderer 为模块单例，整页只创建一次；React 组件只负责挂载与卸载其 canvas，避免 StrictMode 双挂载与移动端 WebGL context 数量上限导致重复创建。
- 按需渲染：仅在动画、过渡或交互期间运行渲染循环，静止时不重绘；阴影贴图关闭每帧自动更新（`shadowMap.autoUpdate = false`），仅在光源变化、上下文恢复或投射阴影的物体位移时按需刷新；进入 2D 游戏后暂停循环并保留 canvas，返回主页直接恢复。
- devicePixelRatio 上限为 2；只用单一主光源投射阴影（日间方向光 / 夜间台灯聚光灯），配合接触阴影与烘焙或伪 AO，不启用实时 SSAO 后处理。
- 阶段一几何体用程序化方式生成（如 `RoundedBoxGeometry`），不引入 glTF 资源管线；以后若引入 glTF，按 mesh 名重新绑定语义材质，不沿用模型自带颜色。
- 处理 `webglcontextlost` 与 `webglcontextrestored`；WebGL 不可用或 context 创建失败时，显示同色板的静态 2D 入口，仍可进入游戏。
- 每个可进入的 3D 入口物件叠加透明 DOM 按钮，承担键盘焦点与读屏；点按与拖动按位移阈值区分，canvas 设置 `touch-action`。

## 静态部署与路由

- Vite 设置 `base: '/'`，面向独立根路径或独立子域名及支持 SPA 回退的静态托管（当前为 Cloudflare Workers Static Assets，配置见根目录 `wrangler.jsonc`）部署，确保多级路径下静态资源寻址正确。
- `wrangler.jsonc` 显式关闭默认 `workers_dev` 与 `preview_urls` 公开地址且不声明 `routes`，自定义域由 Cloudflare 控制台独立管理；`assets.run_worker_first` 仅拦截 `["/api/*", "/ws/*"]` 交由 Worker 与 `GameRoom`（SQLite Durable Object）处理，其余页面路由与带内容 hash 的 `/assets/*` 仍由 Static Assets 直接响应并命中 `public/_headers` 长缓存，不消耗 Worker 请求配额。本地开发通过 Vite `server.proxy` 将 `/api` 与 `/ws` 转发至 `wrangler dev`。
- 视图用原生 History API 切换（不引入 `react-router`）：`/` 为主页，`/<slug>`（如 `/friberg`）为游戏，`/room/<code>` 为跨设备联机房间直达入口，`/__probe` 为临时联机探测诊断页（正式联机上线后移除），未知路径归一化回主页；刷新后停留在当前视图。
- 名录 JSON 通过静态 `import` 打包（文件名带内容 hash），不放 `public/` 运行时 fetch。

## 拆包

- 分为应用与稳定依赖块：`app shell`（React 拆出 `vendor-react`，壳层代码独立）、`playroom`（Three.js 拆出异步 `vendor-three`，场景代码独立）、`cs-guess`（UI、engine 与名录，动态 import，主页渲染完成后空闲时预取）。
- 直接打开或刷新 `/friberg` 或 `/room/<code>` 时只按需加载对应游戏/联机块，不等 Three.js。
- Three.js 就绪前先用 `env-backdrop` 纯色底占位，避免白屏。

## 本地存储

- `localStorage` 键名带命名空间与 schema 版本：`vp:theme:v1` 存整站昼夜偏好（`day` / `night`），`vp:mp:nickname:v1` 存跨游戏复用的联机默认昵称，`vp:cs-guess:stats:v1` 存单人战绩统计与防重题队列（人员 id，联机战绩不写入），`vp:cs-guess:save:v1` 存单人残局；统计项含义见 [docs/game-cs-guess.md](game-cs-guess.md)。
- `sessionStorage` 键名按房间码隔离：`vp:room:session:<CODE>` 存当前标签页的 `{ playerId, seatToken }` 以支持刷新与手机切后台自动重连认领座位（详见 [docs/multiplayer.md](multiplayer.md)）。
- 残局只存 `targetId`、`guessIds`、`startDate` 与 `dataAsOf`，读取时用当前名录重算每格结果；年龄以 `startDate` 为基准计算。
- 读取失败、schema 版本不符、`dataAsOf` 不符或目标与已猜人员不在当前池中时，只丢弃残局，保留统计。
- 所有读写包在 try/catch 中，存储不可用时退回内存，本次会话仍可游玩。
- 已知限制：多个标签页同时写入时以最后一次写入为准，不做同步。

## 名录 schema 归属

- 字段含义、口径与筛选规则只在 [docs/game-cs-guess.md](game-cs-guess.md)。
- 精确的运行时形态（Zod schema）与导出的 TS 类型只在 `src/games/cs-guess/schema.ts`；本文件不复述字段清单。
- `tests/data/` 用该 schema 校验名录，并检查引用完整性与默认参数下的池规模；同时保留非法样例，确认缺失字段与非法枚举会被拦截。
