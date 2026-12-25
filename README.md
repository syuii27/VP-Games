# VP

**Virtual Playroom**

面向移动端优先（兼顾桌面）的轻量网页游乐室。打开浏览器即可进入一间可交互的 3D 书桌空间，点选桌面物件直接游玩不同风格的轻思考小游戏，后续将逐步扩展更多单人玩法与跨设备房间码多人桌游。

在线游玩：https://play.66666657.xyz

| 日间书桌 | 夜间暖灯 |
| :---: | :---: |
| ![日间书桌](docs/images/preview-home-day.png) | ![夜间暖灯](docs/images/preview-home-night.png) |

| 局内界面 |
| :---: |
| ![局内界面](docs/images/preview-friberg.png) |

## 特点

- 交互式书桌主页：以暖橡木书桌与窗景作为游戏入口，点击桌面物件即可进入游玩，取代传统列表菜单。
- 昼夜双态氛围：支持日间暖阳与夜间暖灯两种光学氛围，默认跟随系统深浅外观，也可随时点击台灯或右上角开关切换。
- 静音即玩：全站采用纯视觉反馈与柔和阻尼动效，适配手机竖屏与桌面浏览器，打开链接即玩、无音频打扰。
- 持续扩展：已内置首款文字推理游戏「[弗一把](https://play.66666657.xyz/friberg)」（支持单人自由局与 2–8 人跨设备房间码同题竞速联机），后续将陆续加入更多单人小游戏与 3D 桌面多人桌游。

## 本地运行

前置依赖：Node.js 22.12+（根目录 `.nvmrc` 指定 Node 22）。

```bash
npm install        # 安装依赖
npm run dev        # 启动前端开发服务器（联机联调时另启 npm run dev:worker）
npm run preview    # 预览构建产物（加 -- --host 可供局域网手机访问）
npm run check      # 前端与 Worker 类型检查、数据校验、单元测试与生产构建
```

`npm run sync:data` 仅用于赛后离线更新内置名录数据，运行与构建站点无需执行。

## 文档

- 需求范围与验收标准：[docs/requirements.md](docs/requirements.md)
- 视觉与交互规范：[docs/style-guide.md](docs/style-guide.md)
- 第 1 款游戏规则与名录：[docs/game-cs-guess.md](docs/game-cs-guess.md)
- 前端与 Worker 架构及部署边界：[docs/architecture.md](docs/architecture.md)
- 跨设备房间码联机底座规范：[docs/multiplayer.md](docs/multiplayer.md)
- 放弃的做法与重议条件：[docs/decisions.md](docs/decisions.md)

## 许可证

本项目代码基于 [MIT](LICENSE) 开源；内置 CS 选手名录数据（`src/games/cs-guess/data/`）源自 [Liquipedia Counter-Strike](https://liquipedia.net/counterstrike/)，遵循 [CC-BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) 协议。
