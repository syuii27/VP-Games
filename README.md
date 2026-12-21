# VP

**Virtual Playroom**

面向移动端浏览器优先（兼顾桌面）的网页游戏站。主页本身为可交互场景，整体遵循统一美术风格，通过场景物件进入多种类型的小游戏；以单人轻思考游戏起步，后续逐步扩展多款单人小游戏以及支持跨设备房间码实时互动的多人派对桌游。

## 安装与运行

工程骨架将在阶段一第一步搭建，搭建完成后以下命令可用。

前置依赖：Node.js 20.19+ 或 22.12+（自带 npm）。

- `npm install`：按 `package-lock.json` 安装依赖。
- `npm run dev`：启动本地开发服务器。
- `npm run preview`：本地预览构建产物，加 `--host` 后可在同一局域网的手机上访问。
- `npm run check`：依次执行 `typecheck`（TypeScript 类型检查）、`validate:data`（名录数据校验）、`test`（单元测试）与 `build`（生产构建），全部通过即为验证通过。

## 文档

- 需求范围与验收标准见 [REQUIREMENTS.md](REQUIREMENTS.md)
- 放弃的做法与重议条件见 [DECISIONS.md](DECISIONS.md)
- 视觉与交互规范见 [docs/style-guide.md](docs/style-guide.md)
- 第 1 款游戏「弗一把」规则与名录规格见 [docs/game-cs-guess.md](docs/game-cs-guess.md)
- 前端技术栈与模块边界见 [docs/architecture.md](docs/architecture.md)

## 许可证

本项目基于 [MIT](LICENSE) 开源。
