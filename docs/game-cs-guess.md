# 第 1 款游戏：弗一把（CS 选手猜谜）

本文件为 `VP` 第 1 款单人轻思考 2D 文字推理游戏的唯一玩法与名录规格来源；整站视觉与动效见 [docs/style-guide.md](style-guide.md)，范围边界与阶段验收见 [docs/requirements.md](requirements.md)，前端存储键与 Schema 归属见 [docs/architecture.md](architecture.md)，协议合规与架构取舍见 [docs/decisions.md](decisions.md)。

注：界面展示名「弗一把」，规则参考 `shnlfriberg.online` 的多维属性对比推理机制并由本项目独立重写实现，名录数据由公开客观事实独立维护，与原站无隶属关系（此说明仅留存在仓库文档，不展示于游戏界面）。

## 入口、模式与对局规则

- 主页入口：暖橡木桌面上的摊开「选手档案手账本」物件，点击以安静阻尼平滑过渡至纯 2D 纸面推理界面；退出返回主页采用对称阻尼退场（动效细节见 [docs/style-guide.md](style-guide.md)）。
- 阶段一模式：仅自由随机局（内置短期防重题），每局最多 8 次猜测；猜中目标本人（唯一 `id` 相同）即胜，用完 8 次或主动点击「查看答案」判负。
- 查看答案：主动点击「查看答案」判负后，须展示目标人员的完整 8 列属性行供复盘对照。
- 放弃与重开统计口径：局中途点击「重开」或返回主页均不计负、不中断当前连胜；仅在用完 8 次未中或主动点击「查看答案」时计负并重置连胜。
- 候选范围与防重猜：可搜索与可提交的候选集合严格限定为当前 5 层规则筛选出的活跃候选池；同一局内禁止重复提交已猜人员，下拉列表自动过滤本局已猜 `id`。
- 短期防重题队列：队列上限按 `min(configuredCap, activePoolSize - 1)` 计算（避免活跃池小于配置长度时死锁）；数据校验拦截空池或低于最小可用规模的配置。

## 核心判定规则

每次提交一名活跃池内人员后，按固定 8 列顺序横向输出对比结果：`昵称 | 队伍 | 国家或地区 | 年龄 | 位置 | Major 夺冠 | Major 参赛 | 状态`。

| 字段 | 绿（命中） | 黄（接近） | 灰（不符）与补充 |
| --- | --- | --- | --- |
| `昵称` | 同一人（`id` 相同，立即胜利） | 无 | 非目标人（展示为档案行标题，左置 `board-frame` 竖条） |
| `队伍` | 当前队归并后俱乐部 `id` 相同，或双方均为 `无队伍` | 所猜人员当前队位于目标 `teamHistory`（当前同队优先） | 不符；下放、无签约与退役当前队均记 `null` 并展示为 `无队伍` |
| `国家或地区` | 同国家或地区 | 同赛区（由独立映射表派生 BLAST.tv 7 大赛区） | 不同赛区 |
| `年龄` | 岁数相同 | 相差 `<= 3` 岁 | 差 `> 3` 岁；未中附 `↑`/`↓`；按 `birthDate` 与开局日 `startDate` 动态计算 |
| `位置` | 枚举相同 | 无 | 仅分 `Rifler`（步枪手）、`AWPer`（狙击手）、`Coach`（教练）；取当前位置（已退役取退役前最后/主要位置） |
| `Major 夺冠` | 次数相同 | 相差 `<= 1` 次 | 差 `> 1` 次；未中附 `↑`/`↓` |
| `Major 参赛` | 次数相同 | 相差 `<= 1` 次 | 差 `> 1` 次；未中附 `↑`/`↓` |
| `状态` | 状态相同 | 无 | 仅分 `现役` 与 `退役`；下放、无签约及在任/寻队教练归 `现役`，退出比赛与执教者归 `退役` |

判定口径补充：

- 队伍历史与单向黄格：`teamHistory` 统计 CS:GO 与 CS2 时期历史效力过的正式俱乐部（不含当前所属队，教练同时涵盖选手与教练时期）；黄格判定有意采用单向匹配（仅检查所猜人员当前队是否在目标 `teamHistory` 中），与 `shnlfriberg.online` 保持一致。
- 年龄计算：`birthDate` 必填 `YYYY-MM-DD`，按日历年月日整数拆解计算，禁止使用 `new Date(str)` 避免 UTC 时区偏移；2 月 29 日出生者在平年于 3 月 1 日满岁；单局开局时将当日日历日期锁定为 `startDate` 写入残局，整局所有年龄对比均以 `startDate` 为基准，防止跨午夜或跨生日导致同局年龄漂移。
- Major 统计口径：`majorChampionships` 与 `majorAppearances` 统计全生涯（2013 起 CS:GO 与 CS2 全部 Valve 官方 Major 正赛，不含 RMR 与预选赛）；选手与教练时期的出场与夺冠合并计入（同一届不重复计数）；替补或 stand-in 仅在实际于该届 Major 正赛登场比赛时计入。
- 箭头语义：`↑` 表示目标数值高于所猜人员，`↓` 表示目标数值低于所猜人员。

## 交互、排布与状态视觉映射

- 搜索提交与消歧：输入框固定于底部，输入后候选下拉向上弹出，点选候选项直接提交猜测；搜索按不区分大小写与 Unicode 规范化（NFKD 忽略变音符）匹配 `nickname`；同名人员自动括注国家或地区简称消歧（如 `NiKo（波黑）` 与 `niko（丹麦）`），若同名且同国家或地区仍冲突，追加当前队短名或出生年份二次消歧。
- 移动端软键盘适配：唤起软键盘时通过 `visualViewport` 动态调整底部输入区与上弹候选列表的高度和位置，避免遮挡输入或压扁对照区。
- 次数进度：8 段等宽进度条桌面端置于表格上方，手机竖屏置于底部搜索框正上方。
- 表格排布：桌面端展开为完整 8 列宽表；常规手机竖屏（`>= 360px`，如 `375px`）采用 8 列紧缩单表，要求免横滑、全列严格纵向对齐、表头纵向吸顶，队伍列展示俱乐部 `shortName`、国家列展示中文简称以保障列宽可读；极窄屏（`< 360px`，如 `320px`）优雅降级为允许横向滚动并保持 `昵称` 列左冻结。
- 纸面语义色与非纯色冗余：遵守 [docs/style-guide.md](style-guide.md)，三态分别映射为命中（`piece-green` 底、`piece-green-text` 字、`piece-green-border` 实线边框）、接近（`piece-amber` 底、`piece-amber-text` 字、`piece-amber-border` 虚线边框）、不符（`slot-recessed` 底、`text-primary` 字、`slot-border` 浅边框），数值未中另附 `↑`/`↓` 符号；所有数值列使用 `tabular-nums` 等宽数字对齐，过渡采用安静阻尼。

## 事实名录与可调筛选参数

名录数据与筛选门槛彻底解耦，数据独立存放在版本库 JSON（`src/games/cs-guess/data/`）中并配自动化校验（Schema 与测试位置见 [docs/architecture.md](architecture.md)）。全部客观赛事与选手事实统一以 Liquipedia Counter-Strike MediaWiki API（`https://liquipedia.net/counterstrike/api.php`）为权威来源，通过离线同步工具（`tools/cs-guess-sync/`，严格遵守自定义 `User-Agent`、请求限速与 `tmp/` 本地缓存规范）自动解析并生成；名录数据遵循 Liquipedia CC-BY-SA 3.0 协议并在仓库及游戏信息处注明来源（代码本身保持 MIT，许可取舍见 [docs/decisions.md](decisions.md)）。

### 元数据、Major 届次表与 7 大赛区映射

- 元数据与全局 Major 届次表：名录附 `dataAsOf` 标注数据截止的 Major 届次，并维护一份按时间升序排列的全局官方 Major 届次清单，用于精确界定 2021 斯德哥尔摩 Major 起的参赛次数及「最近 `K` 届」窗口。
- 国家/地区与 BLAST.tv 7 大赛区单一映射表：独立维护 `country -> region` 映射表，记录国家/地区代码、完整中文名、窄屏中文简称及所属赛区；人员表只存 `nationality` 代码，不重复存 `region`，由映射表派生并由校验拦截未登记代码。
  - 7 大赛区枚举：欧洲、独联体、亚太、大洋洲、北美、南美、非洲和以色列。
  - 边界归属约定：俄罗斯、乌克兰、白俄罗斯、哈萨克斯坦、乌兹别克斯坦等前苏联成员国归「独联体」；土耳其、科索沃归「欧洲」；以色列归「非洲和以色列」；蒙古、中国大陆以及中国香港、中国澳门、中国台湾归「亚太」（简称清晰区分）；其余西亚与海湾国家（如沙特、约旦、阿联酋、伊朗、黎巴嫩等）在映射表中显式归入「亚太」，所有已收录国籍均须有显式条目，禁止运行期隐式回退。

### 战队表（`teams.json`）

可收录全部被人员 `teamId` 或 `teamHistory` 引用的历史与现役俱乐部（不限于 2021 起参赛 Major 的战队），确保效力于非活跃头部战队的现役老将与 2021 前老队均能准确映射而不退化为 `无队伍`。

| 字段 | 含义与口径 |
| --- | --- |
| `id` | 俱乐部唯一标识 |
| `name` | 规范队名 |
| `shortName` | 窄屏展示短名（如 `NAVI`、`VP`、`MongolZ`） |
| `aliases` | 同组织别名列表 |
| `majorsSince2021` | 2021 斯德哥尔摩 Major 起参赛届次列表 |
| `stage23MajorsSince2021` | 自 2021 起直邀或进入 Stage 2/3（Top 16，含 Legends/Challengers/Elimination）的届次列表 |
| `stage3MajorsSince2021` | 自 2021 起直邀或进入 Stage 3（Top 8，含 Legends/Elimination）的届次列表 |
| `isOperatingCs2` | 是否仍运营 CS2 分部 |

组织级合并规则：仅合并同一俱乐部组织的更名或中立名（如 `Outsiders` 合并计入 `Virtus.pro`），界面统一显示当前规范队名与短名；不合并跨组织阵容收购（如原 `Gambit` 阵容转入 `Cloud9` 视为两支独立俱乐部），亦不将青训/学院队（Academy）合并至主队。

### 人员表（`players.json`）

| 字段 | 含义与口径 |
| --- | --- |
| `id` | 稳定唯一标识（不得以 `nickname` 作主键） |
| `nickname` | 展示昵称 |
| `nationality` | 国家/地区代码（引用国家映射表） |
| `birthDate` | 出生日期（`YYYY-MM-DD`） |
| `role` | 位置（`Rifler` / `AWPer` / `Coach`） |
| `rosterRole` | `starter` / `bench` / `loan` / `coach` / `null`（外租记 `loan` 并记录当前外租效力队，无归属队或退役为 `null`） |
| `isHeadCoach` | 是否担任所属俱乐部主教练（用于区分主教练与副教练） |
| `teamId` | 当前所属俱乐部 `id`（下放/无签约/退役为 `null`） |
| `teamHistory` | 历史效力俱乐部 `id` 列表（不含当前 `teamId`） |
| `majorChampionships` | 全生涯含教练 Major 夺冠次数 |
| `majorChampionshipIds` | 全生涯 Major 夺冠届次列表 |
| `playerMajorChampionships` | 全生涯选手身份 Major 夺冠次数 |
| `majorAppearances` | 全生涯含教练 Major 参赛次数 |
| `playerMajorAppearances` | 全生涯选手身份 Major 参赛次数 |
| `majorsSince2021` | 自 2021 斯德哥尔摩起含教练 Major 参赛届次 |
| `playerMajorsSince2021` | 自 2021 起选手身份 Major 参赛届次 |
| `top16PlayerMajorsSince2021` | 自 2021 起以选手身份实际打进 Major 16 强（Legends Stage / Elimination Stage / Stage 3）的届次 |
| `cnMajorPlayerAppearances` | 以选手身份代表中国俱乐部参加 Valve Major 正赛次数 |
| `isActive` | 是否现役 |
| `hltvTop20Years` | 2013 起入选 HLTV 年度 Top 20 的升序年份列表 |

### 5 层正交筛选规则（`poolConfig.ts`）

由代码层 `poolConfig.ts` 可调参数控制，统一以 2021 斯德哥尔摩 Major 为现代时间锚点、以 2024 哥本哈根 Major 为 CS2 锚点，取 5 层并集：

| 层级 | 名称 | 默认筛选条件与口径 |
| --- | --- | --- |
| 1a | 现役一线主力 | 仍运营 CS2 分部、最近 `K` 届（默认 `4`）Major 至少参赛 `3` 次且至少 `1` 次获得 Stage 2/3（Top 16）席位的俱乐部，截至 `dataAsOf` 快照的现役主力（`rosterRole === 'starter' \|\| rosterRole === 'loan'`） |
| 1b | 顶尖强队主教练 | 仍运营 CS2 分部且最近 `K` 届 Major 至少 `2` 次获得 Stage 3（Top 8）席位的俱乐部，其现役主教练（`rosterRole === 'coach' && isHeadCoach`） |
| 1c | 近期现役下放/外租缓冲 | 现役下放或母队下放外租的非教练选手（`isActive && (rosterRole === 'bench' \|\| rosterRole === 'loan') && role !== 'Coach'`），CS2 时代选手 Major 参赛 `>= 2` 次，且自 2021 起选手 Major `>= 3` 次或至少 `1` 次以选手身份实际打进 Major 16 强 |
| 2a | 现代荣誉（2021 起） | 自 2021 斯德哥尔摩起曾获 Major 冠军（含教练），或自 2021 年起入选 HLTV 年度 Top 20 |
| 2b | 历史名人堂 | 全生涯入选 HLTV 年度 Top 20 `>= 3` 次（不要求 Major 冠军，覆盖无冕超级巨星）；或全生涯以选手身份夺得 Major 冠军（`playerMajorChampionships >= 1`）、自 2021 起仍有 Major 出场（含教练）且全生涯 Major 参赛 `>= 7` 次 |
| 3 | 现代 16 强常客 | 自 2021 起以选手身份参赛 Major `>= 3` 次且至少 `2` 次实际打进 Major 16 强，且 CS2 时代以选手身份至少参赛 `1` 次（或全生涯选手 Major 参赛 `>= 5` 次） |
| 4 | 中国战队 Major 选手 | 全生涯以选手身份代表中国俱乐部（`TYLOO`、`Lynn Vision Gaming`、`Rare Atom`、`ViCi Gaming`、`Flash Gaming` 等）参加过 `>= 1` 次 Valve Major 正赛（不含纯非选手教练） |
| 5 | 显式冠名与破圈文化特例 | 严格限于 2 名特例——`friberg`（游戏冠名「弗一把」致敬）与 `shroud`（跨圈标志性传奇，纯赛事指标无法捕获），由 `poolConfig.ts` 的 `featuredPlayerIds` 显式配置，不扩展为通用人工白名单 |

### 维护策略

通过离线同步脚本全量生成截止当前最新完赛 Major（`dataAsOf`）的默认 5 层成员及全部被引用战队；每届新 Major 结束后，在同步配置中追加 1 条届次记录（若有新中国俱乐部晋级 Major 则在 `orgs.json` 标记）并运行 `npm run sync:data` 与 `npm run validate:data` 即可完成增量更新。

## 本地记录与本游戏验收要点

- 本地统计项：总局数、胜场与胜率、当前连胜与最高连胜、1–8 步胜场分布、未完成残局进度（刷新自动续存）及近期防重题队列；存储键名、版本兼容与降级策略见 [docs/architecture.md](architecture.md)。
- 本游戏验收要点（本节只列「弗一把」的功能与数据核对项，阶段整体验收标准以 [docs/requirements.md](requirements.md) 为准）：
  - 8 列全维度判定准确：覆盖唯一 `id` 胜负判定、当前同队优先、双方 `无队伍` 判绿、单向历史队伍黄格、BLAST.tv 7 赛区映射黄格、年龄 `<= 3` 与 `YYYY-MM-DD`/闰日/`startDate` 锁定计算、全生涯 Major 冠/次 `<= 1`（含教练合并）、现役/下放/无签约/教练状态口径，以及大小写/变音符搜索与同名二次消歧。
  - 交互与多端排布：候选严格限于活跃池且同局防重猜；`375px` 竖屏下 8 列免横滑且严格纵向对齐（短队名与国家简称可读），`< 360px`（如 `320px`）可平滑横滑并冻结 `昵称` 列；底部搜索上弹、点选直提与软键盘 `visualViewport` 适配可用；三态具备非纯色冗余边框/符号区分。
  - 完整单局与统计闭环：覆盖开局、猜测、猜中胜利、8 次用尽或「查看答案」（展示目标完整一行）判负、中途重开或返回主页不计负不断连胜，以及刷新页面后残局进度与本地统计保持有效。
  - 参数化与数据校验：调整代码层 5 层筛选参数后活跃候选池与可搜集合同步变化，防重题队列按池规模自动封顶；数据校验测试可拦截缺失字段、非法枚举、未登记国家码、悬空队伍引用、跨字段赛事统计矛盾、消歧冲突及空池配置。
