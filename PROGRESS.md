# 进度

## 记录规则

- 只写当前状态、最近完成、下一步与阻塞项；每次任务结束按提交后成立的项目事实覆盖更新，不追加流水账（经过归版本历史）。
- 不记录提交号、日期、版本同步态或本机瞬时状态，避免推送或换机后文档立即失效。
- 仅在存在未完成工作或残留限制时写明做到哪、还差什么与未验证项；阶段收尾后保持极简。
- 长期结论归所属文档，范围与待定项归 `REQUIREMENTS.md`，放弃的做法与重议条件归 `DECISIONS.md`，不在此重复。

## 当前状态

`VP`（Virtual Playroom，`VP-Games`）开发前规格已全部就绪：项目范围与阶段验收（`REQUIREMENTS.md`）、整站视觉与交互规范（`docs/style-guide.md`）、第 1 款游戏「弗一把」规则与名录规格（`docs/game-cs-guess.md`）、前端技术栈与模块边界（`docs/architecture.md`）。工程骨架尚未搭建，仓库内还没有代码。

## 最近完成

敲定前端技术栈与模块边界，新建 `docs/architecture.md` 并在 `AGENTS.md` 登记；`README.md` 补上安装、运行与验证命令；`DECISIONS.md` 新增技术与工程取舍；`REQUIREMENTS.md` 删去待定项，验收补上 `npm run check`、主页按需渲染与 WebGL 降级。同时按审查结论补齐 `docs/style-guide.md` 与 `docs/game-cs-guess.md` 的规格缺口。

## 下一步

阶段一工程骨架：按 `docs/architecture.md` 初始化 Vite、TypeScript、React、Three.js、Vitest 与 Zod，`.gitignore` 补上 `node_modules/`、`dist/`、`coverage/`，建好 `README.md` 列出的 npm scripts，并让 `npm run check` 在空骨架上跑通。

未验证：`README.md` 中的命令要等骨架搭好后实际运行核对。

## 阻塞项

无。
