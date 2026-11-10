# FIVE / CS2 对手速览 · 选图助手

> v0.4.2：默认页面为 **选图助手**。把对手面板截图拖进页面或用 CLI `--image`，程序自己识别昵称并给出 BAN / PICK。本版打磨了深色电竞风界面与响应式排版，并继续优化首屏体积、OCR 队列与响应压缩（见 `docs/optimization.md`）。

## 截图识别（推荐）

**网页版：** 打开“选图助手”，把完美客户端的对手队伍面板或选图页截图**拖进去、点击选择，或直接 Ctrl+V 粘贴**。

1. 程序在本机识别昵称，结果以可编辑的标签显示，并附上置信度。
   - 低置信度，或识别时去掉了装饰符号的名字，会标黄提醒，**不会被丢弃**。
2. 点“用这些名字分析”，或勾选“识别后自动分析”。程序会查到几个人就用几个人的数据：
   - **已确认**：唯一同名。
   - **自动选择·待确认**：多个同名，按 SteamID 尾号、天梯分、场次挑选，并列出备选。
   - **未查到**：没有同名、同名太多，或带装饰符号无法还原，会写明原因。
3. 然后显示地图矩阵和 BAN / PICK。

**命令行：**
```bash
node scripts/veto-cli.mjs --image 截图.png [--image 另一张.png] [--mine-image 我方截图.png] [--json]
# 也可以混用：node scripts/veto-cli.mjs --image 截图.png "手动补一个名字"
```
程序先打印识别出的昵称（含置信度），再输出报告。

**识别引擎：** PaddleOCR v4 中文模型，通过 `@gutenye/ocr-node` 调用 `onnxruntime-node`，在 CPU 上运行。
- **安装与离线：** 模型（约 16 MB）随 npm 包一起安装，**`npm ci` 后可完全离线使用**，不需要 Python、管理员权限或语言包。第一次识别要加载模型，约 0.4 秒；之后每张约 1 秒，同一张 10 分钟内再识别会走内存缓存。
- **体积（v0.4.1）：** `npm ci` 之后会运行 `postinstall`，按当前系统只保留对应平台的 CPU 二进制，并去掉 CUDA/TensorRT。Linux x64 实测 `node_modules` 约 **172 MB**（`onnxruntime-node` 约 47 MB）。Windows x64 预计约 **190 MB**，会保留 `win32-x64`（含 DirectML），不要把 Linux 上裁过的 `node_modules` 拷到 Windows。未裁剪前约 690 MB。可选：安装前设置 `ONNXRUNTIME_NODE_INSTALL=skip`，避免 Linux 先下载约 270 MB 的 CUDA 再删掉。详见 `docs/optimization.md`。
- **识别流程：**
  1. 整图识别一次（大图会先把最长边缩到约 1800 px）。
  2. 找出竖排的队伍列，单独裁剪这一列再识别，避免和旁边无关的文字粘在一起。若识别到两列，会警告无法判断哪边是对手，请裁成一队或手动选择“识别为”。
  3. 用 2 倍、3 倍放大加灰度增强各识别一次，同一行取置信度高的结果。
  4. 过滤“的队伍”、纯数字、PWA 头像水印和地图名。
- **图片处理：** 图片只在内存中处理，**不保存、不上传**；只支持 PNG/JPEG/WebP/BMP/GIF，最大 8 MB，按文件内容校验格式，并按 EXIF 方向校正。OCR 在本机运行，不需要勾选“允许查询”，但昵称查询仍需要。
- **Windows 原生 OCR：** `ocr/pw-ocr.ps1`（Windows.Media.Ocr）保留为可选备用方案。

## 截图 → 分析（助手代读，旧流程）

1. 在选图阶段截一张对手队伍面板的图，发给助手。
2. 助手看图读出昵称，然后在 box 上运行：
   ```bash
   node scripts/veto-cli.mjs "用户2764643" "◢◤Avicii◥◣" "我的大巴好基" "小火龙YEYA" "完美霸霸" [--mine "我方1" …] [--json]
   ```
   - 昵称照截图原样传入，带装饰符号也可以。也可以传 SteamID64 或 `steamcommunity.com/profiles/…` 链接。
   - **能查到几个人就用几个人的数据**：
     - 唯一同名 → **已确认**。
     - 多个同名 → 先看 SteamID 尾号是否与默认昵称“用户+7位数字”一致，再按天梯分、场次自动选择，标为 **自动选择，待确认**，并列出备选 SteamID。
     - 没查到、去装饰后有多个相近账号、资料隐藏或查询失败 → 列在 **未查到** 下，不参与计算。
   - 输出简体中文 Markdown，包含：使用人数 N/5、地图表、BAN 前 3、PICK 前 3（排除前 2 个 BAN）、未查到/待确认、说明。N=0 时不给建议；N≤2 时提示置信度低。始终以退出码 0 结束。
   - `--json` 会把完整结果写到系统临时目录下的 `cs2-veto-last.json`（Windows 一般是 `%TEMP%`）。
   - 查询方式：单并发，请求间隔 ≥1 秒，不重试。成功响应缓存 10 分钟（系统临时目录下的 `cs2-veto-cache.json`），命中缓存不再等待间隔。熔断状态跨次运行保留。CLI 不经过网页里的“允许查询”勾选，只在 stderr 打印一行低频个人使用说明。`--no-cache` 可关闭缓存。
3. 助手把输出整理成选图建议回复。网页版“选图助手”仍可正常使用。

## 选图助手怎么用（网页版）

1. `npm ci && npm run build && npm start`，打开 `http://127.0.0.1:3210`，勾选“允许本次会话查询”。
2. 匹配成功后，把对手昵称（或 SteamID64）填进 5 个格子，可以一次粘贴多行。点“查找”后，从候选里**点选确认**。昵称搜索是模糊匹配，可能有重名，所以不会自动选人。
3. 可选：填我方 5 人，推荐会改用“我方舒适度 − 对手舒适度”。
4. 点“分析”。页面会逐人显示进度，对手优先查询。
5. 可选（仅 Windows，未实机测试）：点“截取并识别”或运行 `ocr\hotkey.ps1`（Ctrl+Shift+F9），OCR 识别完美窗口里的昵称。结果只作为候选，仍需逐个确认。

### 推荐怎么算

- 数据：`pvpDetailStats.hotMaps`，每张图的 `totalMatch / winCount / ratingSum / totalAdr`，其中两个都是总和，要除以场次。统计范围是接口默认范围，并非官方开放 API。
- 收缩（K=8，相当于先加 8 场“50% 胜率、Rating 1.00”的虚拟比赛）：
  - 收缩胜率 = (胜 + 8×0.5) / (场 + 8)
  - 收缩 Rating = (Rating总和 + 8×1.00) / (场 + 8)
- 个人舒适度 = 50 + 15·(收缩胜率−0.5)/0.1 + 15·(收缩Rating−1)/0.15 + 10·(2·场/(场+8) − 1)，限制在 0–100。一张图 0 场约等于 40 分。
- 队伍舒适度 = 有数据成员的平均值。表格同时给出总场次、原始/收缩加权胜率、场均 Rating、ADR，以及最强/最弱成员。
- 样本标记：总场次 <15 或有数据的人 <3 记为“样本少”，<60 记为“中等样本”。
- **BAN** = 对手舒适度最高的 3 张。**PICK/留图** = 去掉前 2 个 BAN 后，(我方 − 对手) 最大的 3 张；没填我方时按 (50 − 对手) 排序。
- 资料隐藏、缺失或查询失败的玩家不参与加权，在表格里单独计数，**不当作 0**。如果 hotMaps 里没有某张图，就记为 0 场，热力图里显示为空白。

### 图池（2026-11-10）

Ancient / Anubis / Cache / Dust II / Inferno / Mirage / Nuke（Cache 于 2026-07-08 替换 Overpass）。来源：senseos.gg 的 map-pool-history（整理自 Valve 公告）、boostpirate.com（2026-11-02 更新）。完美天梯实际可选图和 BP 规则（队长轮流禁图、投票，或每周禁图）未公开核实，以客户端为准。

### 请求边界

- 统计和搜索共用一个单并发闸门，每两次请求至少间隔 1 秒，不重试。成功结果缓存 10 分钟，失败缓存 1 分钟。遇到 401/403/429 或业务拒绝时整体暂停 30 分钟。
- 昵称搜索 `appengine.wmpvp.com/steamcn/app/search/user` 和统计 `api.wmpvp.com/api/v2/csgo/pvpDetailStats` 都是匿名可访问的内部接口，可能随时变化。不使用 token、Cookie 或签名密钥。
- OCR 只截取你自己的完美窗口，临时 PNG 识别后立即删除。不读内存，不注入，不抓包，不模拟点击。

---

# FIVE / CS2 对手速览

Vue 3 + Vite 前端 + Node.js/Fastify 本机助手。中文深色第二屏界面，五张对手历史数据卡片。

> **交付状态：本地基础版 / 自动识别适配待真实日志样本。不是“已在完美平台实机验证的全自动版”。**
> 日志监听、GSI 身份识别、稳定分队模型、查询与 SSE 均已实现；公开 README 没有给出可信的 Wmpvp 十人分队日志行格式，因此真实日志解析器明确保留为 stub，不会用十个 ID 猜敌我。`SCOUT_FIXTURE` 是本项目自定义测试格式，不是完美官方日志格式。演示成功不能证明真实对局自动识别成功。

## 运行（Windows 10/11，或本机 Linux 测试）

建议 Node.js 22.18+ 或24.12+。终端进入目录：

```sh
npm ci
npm test
npm run build
npm start
```

浏览器打开 **http://127.0.0.1:3210**。所有监听仅绑定127.0.0.1，不接受局域网连接。不要将本项目部署到公网。

开发模式：`npm run dev`，访问 http://127.0.0.1:5173 。Vite代理`/api`到3210；GSI仍发送到3210。

离线演示：先停止真实助手，再运行 `npm run demo`，打开3210。演示内置十名合成ID、两队稳定teamId、四份历史资料和一张隐私卡，**不发出任何上游网络请求**。

换端口（PowerShell）：

```powershell
$env:SCOUT_PORT="3211"
npm start
```

如用开发模式且改了助手端口，同时修改`vite.config.js`代理地址。修改后重新下载GSI配置。

## 首次设置

1. 在“连接与设置”明确允许“本次会话查询”。默认关闭查询；重启后重新允许。
2. 下载 `gamestate_integration_scout.cfg`，手动放入：
   `<Steam库>\steamapps\common\Counter-Strike Global Offensive\game\csgo\cfg\`
3. 启动/重启CS2。GSI将自动提供`provider.steamid`，不用先输入自己的ID。可选输入本机SteamID仅用于没有GSI时备用。
4. 明确选择用户自己拥有的普通`.log`文件，点击“开始只读监听”。程序不自动写入游戏配置，不读取登录文件。
5. 真正自动分队还需下述脱敏日志样本适配。目前可粘贴五个不同的SteamID64或`https://steamcommunity.com/profiles/数字`链接启用手动备用查询。自定义`/id/昵称`链接不支持，也不做昵称猜测。

### GSI 配置

下载接口生成下述内容，端口随当前助手端口改变。`<本机随机配对码>`由助手随机生成，仅用于localhost接收GSI，不是任何Steam/完美登录token；不请求用户提供账号密钥。

```text
"Scout Local GSI"
{
 "uri" "http://127.0.0.1:3210/gsi"
 "timeout" "5.0"
 "buffer" "0.2"
 "throttle" "1.0"
 "heartbeat" "15.0"
 "auth" { "token" "<本机随机配对码>" }
 "data" { "provider" "1" "map" "1" "round" "1" "player_id" "1" }
}
```

重启助手会更换配对码，需要重新下载配置替换旧文件。应用不会替用户写入或覆盖已有游戏配置。

助手只保留：本机SteamID、地图、比赛阶段、接收时间。**忽略**整个`allplayers`、位置、血量、武器及原始GSI消息，不展示任何敌方战术信息。当前也不展示实时K/D/A。

GSI在正常参赛状态下不保证提供完整十人`allplayers`，不能仅靠GSI取得五名对手。完整版`allplayers`主要是观战/GOTV能力。地图变化、gameover清理自动名单；GSI90秒无心跳清理自动名单；完整分队快照15分钟无更新视为过期。未来真实适配器必须持续提供新快照。

## 日志路径研究与证据分级

详见 [`docs/research.md`](docs/research.md)，核查日期2026-11-10（新加坡时间）。

### CS2 console.log：路径有公开文档依据

```text
<Steam库>\steamapps\common\Counter-Strike Global Offensive\game\csgo\console.log
```

需要玩家主动在Steam启动选项加入`-condebug`，从下次启动起由游戏自己写入。程序不模拟按键、不执行控制台命令，也不连接NetCon。

自动检测只检查常见Steam安装目录和`steamapps/libraryfolders.vdf`声明的库路径（普通安装元数据），不会扫描整块磁盘。可用Steam“管理→浏览本地文件”确认真实位置。

`status`的公开说明表明它可能输出SteamID，但不提供本项目可依赖的稳定队伍字段。只有ID不能可靠判断五名对手。本项目不会拼接多场ID或按先后顺序猜分队，也不会解析普通聊天文字来认人。

### Wmpvp：仅目录候选，具体文件和格式未核实

```text
%APPDATA%\Wmpvp\logs\*.log
%APPDATA%\Wmpvp\log\*.log
```

这些是**待验证的自动检测候选，不是已经证实的官方实时比赛日志路径**。公开社区README只提到“Wmpvp当前比赛日志”，没有给出准确位置和可引用的原始行。检测仅列出上述候选目录的文件名/元数据，玩家明确选择后才读取一个`.log`。不自动遍历根目录、缓存、会话文件或安装盘。

`%APPDATA%\Wmpvp\demo`有社区下载说明支持，但那是**赛后回放目录，不是实时名单日志**；本项目不读取DEM。

### 真实分队适配仍需要什么

请只提供最少必要的、脱敏的普通日志行或结构说明：

- 同一场比赛的matchId与时间戳；
- 十名玩家的SteamID64（字符串）；
- 每人的稳定队伍字段或初始完整分队快照；
- 本机玩家的关联方式；
- 半场换边前后各一个完整快照，证明CT/T只是当前阵营，不是稳定teamId；
- 新一局开始、离开服务器和结束的边界行。

将所有账号token、Cookie、Authorization、手机号、验证码、服务器连接口令及IP移除。**不要发完整日志**。如真实客户端没有在普通日志输出这些信息，在当前约束下不能保证全自动识别，必须保留手动方案或寻求官方授权数据源，不能转向读取会话/内存/抓包。

当前`server/parser.mjs::parseOfficialLine`只输出ID线索**数量**和“无法分队”状态。它不返回原文，不把未验证的名单推送到仪表盘。它明确跳过含token/cookie/session等敏感标记的行；普通日志行只在本机短暂内存中处理，不保存或上传。

### 自定义测试协议（不是官方格式）

仅`--demo`模式接受：

```text
SCOUT_FIXTURE {"matchId":"fixture:match-001","timestamp":1794300000000,"players":[{"steamId":"76561198000000101","teamId":"squad-alpha","side":"CT"}, ...另外9人...]}
```

必须十人唯一、两队各五人、SteamID与matchId为字符串、时间戳距本机不超过120秒。上述省略号示例不是可直接执行的JSON，见`fixtures/demo.mjs`生成完整样本。

先在本项目fixtures目录创建空的`replay.log`（PowerShell：`New-Item fixtures/replay.log -ItemType File`），在演示设置页选择其绝对路径并开始监听。再运行`npm run fixture:replay`，会在本项目指定的测试文件追加两份新鲜完整名单（换边前/后）。由此可验证watcher→parser→稳定队伍→五卡→SSE链路。fixture日志只在本项目`fixtures/`目录下创建，不碰游戏文件。

## 数据来源与限制

已在2026-11-10小规模匿名验证的社区内部接口：

```http
POST https://api.wmpvp.com/api/v2/csgo/pvpDetailStats
Content-Type: application/json

{"steamId64":"76561198679263757","csgoSeasonId":""}
```

- 它属于完美域名，但**不是已发现的正式官方开放API契约**。无公开限额、SLA、正式个人开发授权保证，随时可能失效。
- 只发送目标SteamID与空赛季参数，不带登录token、Cookie、签名密钥或伪造身份。
- `csgoSeasonId:""`可返回数据，但语义未正式公开，UI标注“默认统计范围未定义”，不冒称当前赛季或生涯全部。
- KD/ADR、胜率、爆头率、近期PW Rating趋势与常用地图；`winRate:0.44`显示44%。保留合法零值。
- `cnt:0`或缺失当成“数据不足”，不把潜在隐藏/未注册/无赛季数据假装成0实力。显式`dataPublic:false/isPrivate:true`标为隐藏，停止处理。
- 顶层`pvpScore:0`曾与搜索接口真实分数矛盾；本版统一显示段位分“未核验”，不展示这个占位0。未集成搜索/昵称自动选人，避免身份碰撞。
- `historyPwRatings`根据实测排列取前十条后反转，绘制旧→新；上游顺序若变化需要适配，绝不编造缺失值。
- 所有SteamID64、matchId保持字符串；对上游数字SteamID拒绝匹配，避免JS精度损失。
- 缓存仅本机内存：成功10分钟、失败1分钟，上限200玩家；单并发、请求起点最小间隔2.5秒、超时12秒、无重试/无轮询上游。重新提交名单最少间隔15秒。
- HTTP401/403/429或非零业务错误：30分钟熔断，显示错误，不绕过。关闭会话查询不会启动剩余排队请求，但已经发出的单次请求可能完成；结果会被版本检查丢弃。
- UI逐卡标记来源、缓存与获取时间（SGT / UTC+8）。高KD不作为作弊定性。

只有在收到可信新名单/手动提交时才查询，SSE心跳不会引发任何上游请求。重连SSE也只读当前快照。

## 已实现 / 未实现

已实现：五卡Vue界面、SSE推送、GSI本机身份自动读取、普通日志增量监听、UTF-8跨块处理、轮转/截断处理、过期/跨局清理、稳定teamId分队算法、手动五人入口、匿名历史统计、缓存限流熔断、错误/隐私/零值区分、Windows候选路径检测、离线演示和自动测试。

已实现（选图）：截图 OCR、昵称搜索、部分玩家也能出 BAN/PICK、CLI `--image`。

未实现：真实Wmpvp分队格式适配（缺少公开原始行和实机样本）、Windows/PAC实机验证、真实比赛自动识别验收、可信当前段位分、打包exe/开机自启、持久化配置和历史数据库。换边算法只经合成样本测试，不能等同于完美实测。

## 安全边界

- 不读取登录会话文件、Cookies、tokens、账户数据库，不提取已有登录凭据。
- 只允许用户明确选择普通`.log`，拒绝可疑凭据/会话/缓存路径、符号链接以及POSIX上非当前用户拥有的文件。
- 起始位置为文件尾，避免把旧比赛当当前对局。监听不会自动回放旧内容。读取每次最多64KB，单行最多64KB，不记录完整原文。
- 不上传完整日志，不保存原始GSI，不展示敌方位置、血量、装备等隐藏战术信息。
- 无内存读取、注入、Hook、NetCon自动执行、键盘模拟、网络抓包、未公开签名WebSocket、复制签名密钥或反作弊规避。
- localhost绑定、Host/Origin检查、POST本机应用标识、GSI随机本机配对码、无CORS放开、生产静态页面CSP。SSE不暴露日志原文。
- 没有完成独立安全审计。不能保证PAC/VAC许可或兼容，不因为“只读”就承诺不会触发平台规则。个人使用也不是内部API授权；使用前确认平台规定。

## 项目结构 / 验证

```text
src/                  Vue 选图助手、仪表盘、设置界面与样式
server/image-ocr.mjs  截图 OCR（PaddleOCR，懒加载）
server/parser.mjs     严格SteamID、官方日志stub、明确fixture parser
server/watcher.mjs    受限只读tail、路径候选检测
server/state.mjs      身份、稳定队伍、版本隔离与状态机
server/stats.mjs      匿名API、字段白名单、缓存限流熔断
server/index.mjs      本机HTTP/SSE、GSI与静态资源服务
scripts/veto-cli.mjs  命令行分析（支持 --image）
scripts/prune-native.mjs  安装后裁剪 onnxruntime 多余平台
docs/optimization.md  体积与性能数据（v0.4.1 / v0.4.2）
fixtures/             合成名单、数据与重放脚本
public/               静态资源
proof/                界面截图、保存HTML、测试说明
```

`npm test`：62 项，覆盖 ID 精度、OCR 样本、UI 工具、OCR 队列、gzip、HTTP 缓存/限流、EXIF、Windows 路径、安装裁剪等。`npm run build` 构建生产前端。

**不要将测试合成数据或fixture日志说成用户真实战绩或官方日志格式。**
