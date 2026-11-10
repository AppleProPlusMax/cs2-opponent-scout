# 公开文档研究记录

研究日期：2026-11-10，新加坡时间。只阅读公开README/说明；不下载或执行第三方对局助手、不审阅其会话提取实现、不读取用户电脑。

## 1. 官方入口与权限

- https://pvp.wanmei.com/ ：“完美世界竞技平台”，官网可访问。
- https://pvp.wanmei.com/csgo/ ：CS2平台入口；本次WebFetch有403响应，不代表站点不存在。
- https://pvp.wanmei.com/privacy ：隐私政策说明平台对局状态/统计可以显示给用户或好友，并可按产品权限设置公开范围，不等于授权第三方抓取所有数据。
- https://news.wmpvp.com/privacy.html ：完美世界电竞移动应用政策。移动端与竞技平台不可混称成官方开发开放平台。

未找到正式开发者文档、个人API key申请、OAuth公开契约、当前比赛五对手接口或官方配额。本项目不把域名存在/CORS放行当许可。

## 2. Wmpvp当前比赛日志：只能确认社区声称可用

https://github.com/joahpass/CS2-Match-Assistant

当前README数据源表写：
- GSI：地图、模式、比赛状态、本方阵营；
- 本机NetCon + console.log：请求/解析status名单；
- 完美平台Wmpvp日志：十人名单、阵营与换边；
- 完美平台授权会话：平台历史统计。

README与DEPLOYMENT.md没有列出Wmpvp具体日志文件路径或包含SteamID/稳定队伍的原始行，故不能凭这些说明准确实现生产解析器。它还使用登录会话和NetCon，而本项目明确不复刻这些能力。

https://github.com/joahpass/CS2-Match-Assistant/blob/main/DEPLOYMENT.md

**路径分级：**
- `%APPDATA%\Wmpvp`：社区数据根目录线索。
- 其`logs/`、`log/`：本项目仅作候选目录探测，未核实官方具体文件，不应称“已验证日志路径”。
- `%APPDATA%\Wmpvp\demo`：下列公开说明记录的是赛后回放目录，不用于实时名单：
  https://cstv.games/en/guides/cs2-demo-download （页面可访问，标记更新2026-10-20）。

**精确行格式结论：未找到能可靠引用的官方Wmpvp SteamID+稳定队伍日志行。** 不猜`playerList/team/camp`等JSON字段；不同数据源的WebSocket字段不能冒充本地日志格式。生产stub不产生分队结果。

## 3. CS2 console.log

https://csdb.gg/guides/cs2-chat-logs/ （本次已打开核实）
说明`-condebug`开启后写入：
`<Steam库>\steamapps\common\Counter-Strike Global Offensive\game\csgo\console.log`。

https://csdb.gg/command/status/ （本次已打开核实）
说明status显示服务器、在线玩家与SteamID，但该页面未给出稳定队伍结构。仅有ID不够可靠分队，status也不是自动触发的官方全名单推送。本项目不连接NetCon、不自动执行status。

公开格式举例有`[U:1:accountid]`/`STEAM_1:x:y`，但没有经当前完美CS2比赛验证的团队字段。未据此实现可靠五对手识别。

## 4. Valve GSI

官方文档URL：
https://developer.valvesoftware.com/wiki/Counter-Strike:_Global_Offensive_Game_State_Integration
本次返回Anubis验证页，未直接读到正文。

交叉验证的公开README：
https://github.com/antonpup/CounterStrike2GSI

其说明：游戏通过HTTP POST发送JSON；正常参赛主要暴露本机玩家信息，观战才可暴露全体玩家。给出CS2 cfg路径`game/csgo/cfg/gamestate_integration_<name>.cfg`。本项目订阅最小`provider/map/round/player_id`；只认`provider.appid=730`与合法`provider.steamid`，不把player.steamid（可能是当前观察目标）作为本机身份，不订阅/存储allplayers。详见主README配置。

## 5. 历史数据接口

原始公开端点来源：
https://pureink.dev/posts/fiddler-surge/ （2021年文章，页面本次读取）
其中记录POST `/api/v2/csgo/pvpDetailStats`与`steamId64/csgoSeasonId`。本文涉及的流量抓取教程未执行，本项目仅使用其公开记录的只读地址。

本次2026-11-10匿名小规模核查：
- https://api.wmpvp.com/api/v2/csgo/pvpDetailStats ，示例ID76561198679263757，空赛季：HTTP200，statusCode0，cnt328，kd0.96，winRate0.44，adr76.41，包含地图、历史PW Rating等非零数据。
- https://appengine.wmpvp.com/steamcn/app/search/user ：无token搜索可返回昵称、SteamID、userId、pvpScore。不同ID/昵称可能命中不同人，未集成身份猜测。
- 同一ID搜索分数1550，detailStats顶层pvpScore为0，因此本版不显示当前段位分。
- 无有效身份/赛季时也可能返回statusCode0但cnt0的默认对象。不能将其当真实0实力。

社区新版文档（非官方，部分已有漂移）：
https://github.com/Redamancy520/PerfectWorld-API-Collection
其新版主页/历史列表要求token/appversion；本项目未使用、不读取任何token，不因匿名新版业务错误转而获取会话。

未采用 appactivity 实时观战 WebSocket。即使服务地址可达，也未证明订阅被授权；本项目不包含其签名、密钥或私有订阅协议。

## 6. 风险结论

匿名可访问不等于官方对外开放或授权。自动对局历史数据展示与非公开战术信息是不同需求；本项目仅做历史数据，不创造ESP。PAC兼容/许可须用户向平台确认，未实机验证，不承诺零封号风险。个人自用也应尊重隐私及平台限流/授权拒绝。


## v0.2 选图阶段调研（2026-11-10，仅公开资料）

| 问题 | 结论 | 证据等级 |
|---|---|---|
| 选图阶段能否拿到对手名单 | 公开资料里没有找到完美 2026 版选图界面的截图或说明，无法确认是否显示 10 人昵称/头像。旧资料：2018 年的单排模式（5E 文章描述）由队长按 1-1-1-1-1-1 轮流禁 7 张图；2021 年完美“绿色认证/绝对单排”引入地图与服务器投票；2021-11 起 B 段以上每周投票禁一张图 | 未核实（推断） |
| 选图时 GSI / console.log | 游戏尚未连接服务器，GSI 和 console.log 都没有对手信息 | 高 |
| Wmpvp 普通日志 | 客户端是 Electron，固定 1280×800（blog.ny4.dev，2026-04）。`%APPDATA%\Wmpvp\logs\main.log` 只是 electron-log 的默认路径推断，没有公开样本证明里面有名单 | 未核实 |
| 社区工具 | joahpass/CS2-Match-Assistant 要到进服后才有名单，还要读登录会话；qianjiachun/cs-match-helper 号称“准备阶段读取”，但仓库现在 404，方式未知，**不采用**；CS2UID、cs2radar 等机器人需要完美登录 | 中 |
| 可接受的名单来源 | ①用户粘贴昵称/SteamID；②OCR 识别用户自己的屏幕；③将来如有脱敏样本证明普通日志含名单，再做解析 | — |

### OCR 可行性

- **Windows.Media.Ocr（首选）**：Win10/11 自带，免费，热启动约 170 ms。需要以管理员安装 `Language.OCR~~~zh-CN`。PowerShell 5.1 通过 WinRT 调用，语言标签 zh-Hans-CN。中文结果常在字之间插空格，已在 `extractNameCandidates` 里合并。不提供逐字置信度。
- **PaddleOCR**：中文最准，但要 Python 和约 100 MB 模型，太重，留作以后选项。
- **tesseract chi_sim**：对游戏 UI 小字、花体和混合字符的效果差，不推荐。
- **主要风险**：昵称里的特殊符号、emoji 和相似字（0/O、l/1/I）；头像框或装饰遮挡；窗口缩放或高 DPI；还不知道选图界面是否显示全部 10 人，以及敌我在哪一边。已经做了 2 倍放大再识别；结果只作候选，必须经搜索和人工确认。
- **ToS / PAC**：只是被动截取自己的屏幕，不触碰游戏或客户端进程，风险低于任何读进程的方案，但没有找到完美的明确许可，使用前请自行确认平台规则。

### 实测（2026-11-10 17:57 SGT，一次请求）

`76561198679263757` 的 hotMaps 只有 de_dust2（327 场 / 143 胜 / ratingSum 341.73 / totalAdr 24994，即 Rating 1.045、ADR 76.4）和 de_mirage（1 场）。已确认字段是总和，地图 ID 为 `de_*`，见 `proof/live-veto-check.json`。没有在 hotMaps 中出现的地图记为 0 场。hotMaps 是否会被截断成前 N 张图，尚未确认。


## 实测：用户提供的一支历史对手队伍（2026-11-10 18:00 SGT 前后）

| 面板昵称 | 搜索结果 | 结论 |
|---|---|---|
| 用户2764643（队长★，默认头像） | 2 个完全同名：76561199782764643（天梯分 1483，30 场）和 76561199732764643（无天梯分，1 场），两者 SteamID 后 7 位都是 2764643 | 证实默认昵称 = “用户” + SteamID64 后 7 位，会撞名，需要用户确认 |
| ◢◤Avicii◥◣ | 前 3 页都没有完全同名的账号；去掉装饰后有 11+ 个 “Avicii” 变体 | 无法确定，需要从客户端取 SteamID |
| 我的大巴好基 | 唯一完全同名：76561199204459818（1650） | 可直接确认 |
| 小火龙YEYA | 唯一完全同名：76561199586842224（1805） | 可直接确认 |
| 完美霸霸 | 唯一完全同名：76561199850054221（1609） | 可直接确认 |

发现的问题与修复：
- 原来的 exact 只比较小写，会漏掉全角字符、`\u3000` 空格和 `\u2067` 等不可见字符。现在分三级：完全同名 / 忽略全角与空格 / 去装饰后相同。
- 没有同名结果时，自动用去装饰关键词补搜一次（最多 2 次请求）。第 2–3 页只在用户点“更多结果”后请求。
- 默认昵称标记“ID尾号一致”。
- 允许 steamcdn-a.akamaihd.net 头像。
- 0 场的地图不再评“最强/最弱”。

OCR 离线对比（**不是 Windows OCR**；原截图文件不在 box 上，改用合成的同版式面板，RapidOCR/PP-OCR，13 px 字号）：
- 4 个中文/数字昵称都能正确识别。
- ◢◤◥◣ 装饰符号会被直接丢掉，Avicii 常被识别成 Avicili/Avicil。放大 2 倍后正确。
- 因此 OCR 结果必须再经搜索和确认。建议 `-Crop` 只截昵称列，跳过左侧头像和队长★。


## v0.3：截图 → CLI 流程

用户在聊天里发送截图，助手用视觉读出昵称后运行 `scripts/veto-cli.mjs`。解析逻辑在 `server/resolve.mjs`，报告格式在 `server/report.mjs`。

自动选择规则（不阻塞，但不静默）：
1. 唯一同名（含忽略全角、空格、不可见字符后同名）→ 已确认。
2. 多个同名 → 默认昵称优先选 SteamID 尾号一致的，其次按天梯分；都没有天梯分时，查最多 3 个，选场次最多的。结果标为“待确认”并列出备选。
3. 去装饰后只有 1 个相近账号 → 自动选择，标为待确认；有多个相近账号 → 不用。
4. 选中账号资料隐藏、无数据或查询失败时，改试下一个同名账号，同一账号不重复请求。

2026-11-10 用五人实测：用了 4/5 人，◢◤Avicii◥◣ 因有 11 个相近账号未使用。结论与网页版一致：BAN Dust II、Mirage，PICK Inferno。


## v0.4：程序内置截图识别

在真实样本 `fixtures/user-opponent-panel.png`（210×557，5 张对手卡片，左边缘有“队的de / 的队伍”）上实测的引擎对比：

| 引擎 | 安装 | 结果 |
|---|---|---|
| **@gutenye/ocr-node**（PaddleOCR v4 + onnxruntime-node） | 纯 npm，模型随包附带，离线可用 | 原图 5/5，但“我的大巴好基”和左侧“人的de”粘成一行，Avicii 识别为“4Avicli47”。2 倍灰度：Avicii 识别为“Avicii4”。**按列裁剪后 5/5 全部正确**，装饰符号被去掉 |
| tesseract.js chi_sim | 纯 npm，但首次运行要从 CDN 下载约 40 MB 语言数据 | 原图结果是“用 户 2764643”“ApAviciinr”“lvEVA”“半 关 二 二”；3 倍灰度丢掉了“用户2764643”，“完美霸霸”识别成“完美 某 午”。**不采用** |
| Windows.Media.Ocr | 需要管理员安装语言包，只能在 Windows 上用 | 保留为备用，未实测 |

最终流程（`server/image-ocr.mjs`）：
- 整图识别后找竖排列（每列 ≥3 个框）。
- 裁剪这一列，用 2 倍和 3 倍放大加灰度增强各识别一次，同一行取置信度高者。
- 清洗：去掉“的队伍”、纯数字、PWA/PAA 头像水印、地图名和左边缘碎字；对“两端粘了数字的拉丁名”做修剪，标为低置信度和“带装饰”。

样本结果：

| # | 期望 | 识别 | 置信度 |
|---|---|---|---|
| 1 | 用户2764643 | 用户2764643 | 1.00 |
| 2 | ◢◤Avicii◥◣ | Avicii（原文 Avicii47，标为低置信度/带装饰） | 0.82 |
| 3 | 我的大巴好基 | 我的大巴好基 | 1.00 |
| 4 | 小火龙YEYA | 小火龙YEYA | 0.99 |
| 5 | 完美霸霸 | 完美霸霸 | 0.97 |

解析时，OCR 读不出装饰符号的名字如果有多个同名账号，一律排除（Avicii 有 10 个），不会去猜。对非默认昵称，同名超过 3 个也会排除。

未验证的部分：
- 完整的选图页布局（是否双方各一列、是否横排、分辨率和缩放）。
- 截图里同时有两队时，程序只按列从左到右返回，**分不清哪边是敌方**，需要用户在“识别为”里选，或分两次截图。
- 头像框和装饰字体对识别的影响。
