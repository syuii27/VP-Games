# 进度

## 记录规则

- 只写当前状态、最近完成、下一步与阻塞项；每次任务结束按提交后成立的项目事实覆盖更新，不追加流水账（经过归版本历史）。
- 不记录提交号、日期、版本同步态或本机瞬时状态，避免推送或换机后文档立即失效。
- 仅在存在未完成工作或残留限制时写明做到哪、还差什么与未验证项；阶段收尾后保持极简。
- 长期结论归所属文档，范围与待定项归 `REQUIREMENTS.md`，放弃的做法与重议条件归 `DECISIONS.md`，不在此重复。

## 当前状态

第 1 款游戏「弗一把」的数据源同步工具、截止 `singapore-2026`（PGL Major Singapore 2026）的正式名录 JSON、完整 Zod schema 与纯逻辑引擎均已就绪并通过 `npm run check`。当前正式默认池共 320 人（子池 1：34 支现役头部战队 194 人；子池 2：126 名冠军/Top 20/老将），覆盖 25 届官方 Major、86 个国家/地区映射与 1,146 支被引用俱乐部。2D 纸面界面、本地存储适配与主页 Three.js 场景尚未实现。

## 最近完成

敲定 Liquipedia MediaWiki API 作为第 1 款游戏唯一数据源（代码保持 MIT，名录 JSON 遵循 CC-BY-SA 3.0 署名），同步更新 `DECISIONS.md`、`docs/game-cs-guess.md`、`docs/architecture.md` 与 `README.md`；新建可复现离线同步工具 `tools/cs-guess-sync/`（限速批拉、`tmp/liquipedia-cache/` 缓存、重定向归一化与模板解析）及 `npm run sync:data`；生成 `src/games/cs-guess/data/`（截止 `singapore-2026`）并接入 `tests/data/official-dataset.test.ts`，全量通过 `npm run check`。

## 下一步

实现「弗一把」2D 纸面界面（`src/games/cs-guess/ui/`）与本地存储适配（`vp:cs-guess:stats:v1`、`vp:cs-guess:save:v1`），打通开局、搜索上弹、8 列判定、`375px` 竖屏单表与 `< 360px` 横滑冻结、`visualViewport` 软键盘适配、查看答案、结算统计与刷新续存闭环；随后实现主页 Three.js 书桌窗景场景与 WebGL 2D 降级。

未验证：真实浏览器交互渲染、`375px`/`320px` 竖屏布局、WebGL 按需渲染与 2D 降级待界面与 3D 场景实现后验证；320 人名录除抽检项外的全部个体字段仍以 Liquipedia 词条为准，paiN 新人 `Rkzinho` 因尚无 Liquipedia 词条与公开出生日期暂未收录（待词条建立后随 `npm run sync:data` 自动补入）。

## 阻塞项

无。
