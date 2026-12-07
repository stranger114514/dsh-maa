# 明日方舟界面地图（实测坐标 + MAA 模板对照）

> 坐标全部是**截图坐标**（1280×720），直接喂给 `maa_tap` / `maa_drag`。
> 「实测」= 我在本机点过并截图确认；「未实测」= 只是从 MAA 资源里读出来的，用之前先截图核。

## 0. 一上来先看这一节

| 你想干的事 | 走哪条路 |
|---|---|
| 打主线 | 主界面 → **终端** → 中间 MAIN THEME 大图 → 关卡节点 → 详情 → 开始行动 |
| 打活动 | 主界面 → **终端** → 左上 **ATTENTION 活动卡** → 活动主页 → **进入活动** → 关卡图 → 节点 → 详情 |
| 演习（不花理智） | 关卡详情右下 **演习** → 编队页 → **开始行动**（页面右下会写 DRILL PLAN） |
| 看卫戍协议 | 主界面 → 终端 → 右上 TO-DO 的 **卫戍协议 规程** |
| 基建收菜 | 主界面 → **基建** → 点黄色的圆形箭头 |
| 看任务/领奖励 | 主界面 → **任务** |
| 抽卡 | **别做**。主界面「干员寻访」在禁区里，会被 `maa_guard` 拒绝 |

## 1. 主界面（Home）

左上角一排图标（实测）：

| 坐标 | 图标 | 作用 |
|---|---|---|
| 50,38 | 齿轮 | 设置（MAA 用这个模板判断"在主界面"） |
| 115,38 | ⚠ | 公告 |
| 200,38 | ✉ | 邮件 |
| 265,38 | 日历 | 签到 |
| 348,38 | 头像 | 个人资料 |

右侧功能块（实测）：

| 坐标 | 文字 | 作用 |
|---|---|---|
| 825,190 | 终端 | 主线 / 活动 / 往日作战，**所有关卡入口都在这** |
| 738,333 | 编队 | 队伍管理 |
| 1020,333 | 干员 | 角色管理（升级、技能、模组） |
| 825,490 | 采购中心 | 商店（信用商店在里面） |
| 1010,490 | 公开招募 | 招募（**加急许可被护栏禁用**） |
| 1150,490 | 干员寻访 | **抽卡，禁区**（`干员寻访（防抽卡）`） |
| 760,590 | 任务 | 日常/周常/主线任务，领奖励 |
| 1018,590 | 基建 | 制造站/贸易站/宿舍，收菜换班 |
| 1200,590 | 仓库 | 材料库存 |
| 330,590 | 好友 | — |
| 365,660 | 档案 | 剧情回顾 |

底部导航（实测）：终端 68,665 · 作战 275,665 · 编队 480,665 · 招募 705,665 · 基建 1005,665 · 档案 1180,665。

⚠️ **连续按返回键 3 次以上会弹「是否确认退出游戏?」**（✕ 444,495 / ✓ 644,495）。
退回主界面时，看到主界面就停手，别再按。

## 2. 终端（Terminal）

| 坐标 | 元素 | 说明 |
|---|---|---|
| 718,200 | ATTENTION 活动卡 | 当期活动（RETRACING／火蓝之心等轮流显示） |
| 718,390 | MAIN THEME 大图 | 主线，下面写当前进度（如 17-18） |
| 250,570 | 左下横幅「<活动名>活动已开放」 | 也能进活动 |
| 1105,120 | 数据增补条 | 本期通行证进度 |
| 1105,160 | 数据增补仪 | 同上 |
| 1105,243 | **卫戍协议 规程** | 进卫戍协议主页 |
| 1105,350 | 集成战略 PIN UP | 沉沦者的黑流树海（Roguelike） |
| 1105,578 | 前往上一次作战 | 一键回到上次打的关 |

## 3. 活动主页（以「火蓝之心」为例，实测）

| 坐标 | 元素 | 说明 |
|---|---|---|
| 1145,620 | 进入活动 | 进关卡图 |
| 1140,532 | Story » | 剧情回顾 |
| 620,570 | 60/60 | **活动体力**（不是理智） |
| 1105,50 | 3/3 | 阶段进度 |
| 标签「新手入门 / 特殊地形」 | — | 机制说明，点开看规则 |

活动主页 → 进入活动 → 关卡图：节点是六边形，点节点出详情；右下「地区切换」+ 难度（EX / 1 / 2）切换。

## 4. 关卡详情（实测）

| 坐标 | 元素 | 说明 |
|---|---|---|
| 995,675 | **演习** | 不花理智，编队页右下写 DRILL PLAN；演习券每天有限 |
| 1140,660 | **开始行动** | 花理智；下面小字是消耗 |
| 1120,594 | 代理指挥 checkbox | 已通关的关可以勾，让 AI 代打 |
| 1080,172 | 推荐平均等级 | 红条数字 |
| 1105,240 | 剧情 | 关卡背景故事 |
| 1005,432 / 1160,432 | 敌方情报 / 地图 | 放大镜图标 |

## 5. 编队页（实测）

| 坐标 | 元素 |
|---|---|
| 940,38 | 快捷编队 |
| 1236,38 | 删除干员（红色垃圾桶，**别乱点**） |
| 1105,505 | **开始行动 / OPERATION START**（演习时写 DRILL PLAN） |
| 250/500/750/1000,697 | 第一/二/三/四编队 标签 |
| 883,697 | 铅笔 = 进入编辑（拖干员要先点它） |
| 六格×两行 | 干员卡位，第一行 y≈220，第二行 y≈555；列 x≈250/445/640/835/1015 |

## 6. 战斗（实测）

| 位置 | 元素 |
|---|---|
| 顶部中间 | 敌人剩余 / 生命值；演习时写「演习中」 |
| 右上 1090,45 | 倍速 1X/2X |
| 右上 1205,45 | 暂停（暂停后同一位置变 ▶） |
| 移动端另有 1245,172 暂停图标 | 右侧提示条旁 |
| 底部 y≈690 | 干员条，卡片上的数字 = COST |
| 右下 | 当前 COST 数字（**放人是看这个，不是看卡面**） |
| 蓝框格子 | 可部署位 |
| 红框格子 | 敌方出生点 / 被阻挡位 |

放干员的标准手势见 8.1。落格成功的判据：**右下 COST 立刻变化**。

### 「划火柴」到底怎么才算数

| 做法 | 结果 |
|---|---|
| 点右上 `1205,45` 暂停 → 拖干员 | ❌ **不行**。暂停是遮罩，按下即恢复，手势落到干员条上变成「看详情」（实测 COST 19→28、弹出赫默面板、人没上场） |
| 不暂停，直接快速拖 | ✅ 可行，但只是"快"，不是 0 帧 |
| MuMu 的时停 + 拖拽 | 原理上正确（冻结渲染、游戏不知道），但**对 adb 通道无效**，见 8.3 |

## 7. 基建（实测）

| 元素 | 说明 |
|---|---|
| 151,126 进驻总览 | 一键看所有房间的干员 |
| 151,204 建造模式 | 重建/升级房间，**别乱开** |
| 黄色圆形箭头 | **可收取**，点它收菜 |
| 蓝色 ⇦ 图标 | 派遣/加速提示 |
| 房间卡 | 制造站（黄）/ 贸易站（蓝）/ 发电站（绿）/ 宿舍 / 控制中枢 / 加工站 / 办公室 / 训练室 / 会客室 / 回收站 |

## 8. 战斗进阶

### 8.1 部署的正确手势（MAA Copilot 的等价物）

MAA 作业里写的是语义坐标 + 方向：

```json
{"type":"Deploy","name":"先锋","location":[5,3],"direction":"Right"}
```

`location` 是**格子行列**（不是像素），`direction` 是朝向。对应手动操作是**三步**：

1. 按住底部干员卡；
2. 拖到目标格子（仍然按着）；
3. **不停手**，继续往目标方向拖一小段定朝向，再松手。

封装成 `maa_deploy {cardX,cardY,cellX,cellY,direction}`。
只拖到格子就松手 = 没定朝向，容易回弹——这很可能就是之前"人没放上去"的另一个原因。

格子坐标库：`resource/Arknights-Tile-Pos/`；作业样例：`resource/copilot/`（含 `OF-1_credit_fight.json`）。

### 8.2 延迟补偿：`maa_step`（给"想得慢"的模型用）

模型每步要截图 + 推理，正常一局 2-3 分钟会被拖垮。正确用法**不是**"暂停中放人"（遮罩吃手势），而是：

> 暂停（想多久都行）→ 一次调用里「解冻 → 0.5 秒内拖一个干员 → 立刻再暂停」→ 继续暂停着想下一步

`maa_step` 实测（DS-1 演习）：

| 参数 | 结果 |
|---|---|
| hold 200 / move 420 / resumeDelay 320 | 回到 PAUSE，**COST 只涨 1**（游戏实际只跑了约 1 秒） |
| hold 300 / move 500 / resumeDelay 450，落点在高台 | 回到 PAUSE，COST 不涨，但**干员没落地** |

- 机制成立：暴露时间压到 1 秒内，思考时间不受限；PAUSE 持久，不会自己恢复。
- 失败多数是**落点/朝向**问题（地面单位放高台、没定方向），不是延迟。
- `resumeDelayMs` 别低于 320：恢复动画没走完时手势会被吃掉。

### 8.3 MuMu 键鼠方案：两套对比 + 对 adb 无效

| | 血狼破军方案（1920×1080） | 默认方案（1600×900） |
|---|---|---|
| 时停 | **ESC** | **F** |
| 普通暂停 | 空格 | G 或 0 |
| 划火柴 | 「空格解暂停 → 拖干员 → ESC 暂停」三步 | 「鼠标右键一键划火柴」，依赖真实鼠标指针 |
| 倍速 | D | 空格 |
| 分辨率 | 与设备 1920×1080 一致 | 需另下适配方案 |

**但实测（已切血狼方案后重测）**：

| 发送 | 结果 |
|---|---|
| `dt_key "escape"`（战斗进行中） | 出现 `PAUSE` → 被当成 **Android 返回键** |
| `dt_key "escape"`（已 PAUSE） | **直接判「任务失败」** |
| `dt_key "f"` | 无效果 |

根因不是方案没切，而是**通道不同**：MuMu 键位只翻译真人键鼠（走它自己的输入转发层），
MAA/插件走 **adb 注入**，完全绕开这一层。

**结论：模拟器时停对自动化没有意义，别再折腾。冻结时间只能靠游戏内暂停 + `maa_step`。**

### 8.4 PC 端（鹰角启动器 / 官方客户端）怎么接

`C:\Users\Public\Desktop\明日方舟.lnk` 指向：

```
Target : D:\Hypergryph Launcher\Launcher.exe
Args   : --game=Arknights --reason=4
Game   : D:\Hypergryph Launcher\games\Arknights Game
```

**能连，但入口不是 `AsstConnect`。** 官方头文件里 PC 端是：

```c
AsstBool AsstAttachWindow(AsstHandle h, void* hwnd,
                          uint64_t screencap_method, uint64_t mouse_method, uint64_t keyboard_method);
AsstAsyncCallId AsstAsyncClick(AsstHandle h, int32_t x, int32_t y, AsstBool block);
```

插件已封装成 `maa_attach`：

```text
maa_attach {title:"明日方舟"}      # 或 hwnd:"<dt_windows 给的>"
maa_shot                           # 走 Win32 截图
maa_task {type:"StartUp"}          # 任务链照常，底层换成 Win32
```

参数（位掩码，默认 16 / 4 / 4）：

| 截图 `screencap` | 值 | 说明 |
|---|---|---|
| GDI | 1 | 最通用，偶发黑屏 |
| FramePool | 2 | 部分 Unity 窗口可用，最快 |
| DXGI_DesktopDup | 4 | 抓整个桌面 |
| DXGI_DesktopDup_Window | 8 | 抓单窗口，硬件加速窗口常用 |
| **PrintWindow** | **16** | 默认；被遮挡也能抓 |
| ScreenDC | 32 | 兜底 |

| 输入 `mouse/keyboard` | 值 | 说明 |
|---|---|---|
| Seize | 1 | 抢真实输入（会动鼠标、要前台） |
| SendMessage | 2 | 后台发消息，同步 |
| **PostMessage** | **4** | 默认；后台发消息，异步 |
| LegacyEvent | 8 | 老式事件，兼容性兜底 |
| +32 / +64 / +128 / +256 | | 带光标位置 / 带窗口位置 的变体 |

与模拟器通道的区别：

| | 模拟器（MuMu） | PC 端（Win32） |
|---|---|---|
| 连接 | `AsstConnect(adb, 127.0.0.1:16384, MuMuEmulator12)` | `AsstAttachWindow(hwnd, …)` |
| 截图 | `adb exec-out screencap`（266ms） | Win32 截图（PrintWindow/DXGI） |
| 点击 | `adb shell input tap` 或 minitouch | `AsstAsyncClick`（Win32 消息，可后台） |
| 拖拽 | minitouch 真触摸可用 | **C API 只暴露 click，没有 swipe** |
| 抢前台 | 否 | PostMessage 不抢；Seize 会抢 |

所以 PC 端适合：**跑任务链（Copilot/基建/刷关）+ 后台点按钮**；
需要"拖干员"的实时操作，仍得回模拟器走 minitouch，或用 `dt_*` 直接对窗口发输入。

### 8.4.2 MAA GUI 的真实做法（源码 `Main/AsstProxy.cs` + `ConnectionExtra/Win32Extra.cs`）

```csharp
// 1) 必须管理员，否则弹「以管理员身份重启」
if (!Bootstrapper.IsUserAdministrator()) { ... RestartAsAdmin(); return false; }

// 2) 按窗口标题【精确相等】找窗口（不是子串）
string targetWindowName = SettingsViewModel.GameSettings.ClientType.ToGameWindowName();
var foundWindows = FindWindowsByName(targetWindowName);   // title == windowName

// 3) 同步 API，参数来自 Win32Extra
GameAudioMuteManager.CaptureWindowPlacement(hwnd);
bool ret = MaaService.AsstAttachWindow(GetHandle(), hwnd, screencapMethod, mouseMethod, keyboardMethod);
```

`Win32Extra` 的默认值与硬规则：

| 项 | 值 | 说明 |
|---|---|---|
| ScreencapMethod | `PrintWindow`(16) | 默认 |
| MouseMethod | `PostMessageWithWindowPos`(256) | 默认 |
| KeyboardMethod | `SendMessage`(2) | 默认 |
| **禁用** | `SendMessage`(2) / `PostMessage`(4) | 代码注释：纯消息鼠标输入**在界面中永久禁用**，历史配置回落 |
| 联动 | MouseMethod 为 `*WindowPos` 时 | **强制 ScreencapMethod = PrintWindow** |

**按这套参数重测（管理员下）**：

| 步 | 结果 |
|---|---|
| `AsstAttachWindow(hwnd, 16, 256, 2)` | ✅ **`attachReturned: true`**（同步版；之前非管理员时失败） |
| `AsstAsyncScreencap` + 读图 | ✅ 正常 |
| `AsstAsyncClick` | ❌ 仍 `0xC0000005` —— **GUI 根本不调这个 API**，它是坏的 |
| `maa_task {type:"StartUp"}` | ⚠️ 报"全部完成"但画面没动，回调只有 `ScreencapCost` |

任务链不动的原因就是那条一直没解决的：`UnsupportedResolution: 2560x1600 Not 16:9`。
**要真正用起来，必须把游戏改成 1920×1080（16:9）。**

### 8.4.3 坐标自动翻译 + 点击校验（PC 端专用）

坐标换算全在 worker 里，调用方只给**截图坐标（1280×720）**：

```
物理x = 截图x × clientW / shotW      // 2560/1280 = 2.0
物理y = 截图y × clientH / shotH      // 1600/720 = 2.222
SetCursorPos(物理x, 物理y) → mouse_event(DOWN/UP)
```

MAA 自己也是这样做的（`Controller::click` 收的也是 1280×720 系坐标，内部按 `display_size` 换算），
`UnsupportedResolution` 只影响**识别**，不影响点击换算。

**新加：`maa_tap` 默认带自动校验**（`verify: false` 可关）：

1. 点之前抓一帧指纹（MD5）
2. 点击 → 每 200ms 抓一帧，最多 1.2 秒
3. 变了 → 返回「画面已变化 ✓」
4. 没变 → 在同一处按 (3,3) / (-4,0) / (0,-4) 各补点一次，命中就告诉你「要偏 dx,dy」
5. 全都没中 → 返回「**画面没有变化**」，别在原地反复点

实测（PC 端 2560×1600）：主界面点「任务」、基建点宿舍、点制造站收取箭头，三次全部返回「画面已变化 ✓」。

| 项 | 结果 |
|---|---|
| 同步 `AsstAttachWindow` | 6 种截图方式里 **只有 PrintWindow(16) 直接失败**，其余返回 `attachReturned:false` 但 `AsstConnected=true` |
| **异步 `AsstAsyncAttachWindow`** | 返回 id、`attachReturned:true`，但异步回调仍是 `{"what":"AttachWindow","ret":false,"cost":536}` → **实际没绑成功** |
| 截图 | ✅ **FramePool(2) 能抓到被 CS2 遮挡的方舟画面**，`ScreencapCost 18ms`（模拟器 adb 是 266ms，快 15 倍）；DXGI桌面/ScreenDC 抓到的是前台 CS2 |
| 点击 `AsstAsyncClick(block=true)` | ❌ **worker 直接访问冲突崩溃**（0xC0000005） |
| 点击 `AsstAsyncClick(block=false)` | 返回 asyncId，但等不到 Click 回调 → 无证据说明生效 |
| 分辨率 | `UnsupportedResolution: 2560x1600 Not 16:9` —— MAA 只认 16:9，窗口必须改成 1920×1080 之类 |

**结论：PC 端目前只能当"眼睛"（后台截图），不能当"手"。**
要用 PC 端跑任务链，先把游戏分辨率改成 16:9，并接受 attach 回调 ret:false 带来的不确定性。

**要"后台操作"，模拟器（adb）反而是更成熟的那条**：`adb shell input tap` 是注入 Android 事件，
不依赖窗口焦点、不抢前台——之前担心的"抢窗口"只发生在 `dt_*`/Seize 那类 Win32 真实输入上。

## 9. MAA 资源里的识别锚点（用来判断"这是什么界面"）

| MAA taskid / 模板 | 含义 | 区域 roi |
|---|---|---|
| `Return.png` / `Return-White.png` | 左上返回 | [0,0,180,80] |
| `StartButton1`（OCR：开始行动/开始作战/开始推演） | 关卡详情「开始行动」 | [1010,625,260,61] |
| `StartButton2.png` / `StartButton2Adverse.png` | 编队页「开始行动」 | [1000,350,220,340] |
| `StartButton1TryAgain` | 演习/重试按钮 | — |
| `SwitchTheme@ToggleSettingsMenu.png` | 主界面齿轮（MAA 用它确认"在家"） | [227,327,159,152] |
| `EnterEpisodeNew` / `00@…`~`17@…EnterEpisodeNew` | 主线第 0~17 章入口 | — |
| `SideStoryStage`（OCR） | 活动关卡名 | [0,60,1280,550] |
| `FightSeries-*` | 系列关/多关卡同屏切换 | — |
| `Copilot@SkipThePreBattlePlotConfirm` | 跳过剧情后的确认 ✓ | — |
| `PreStartCheck` → `StartButton1` | 战前检查 → 开始 | — |

用法：截图看到某个元素时，先在 MAA 的命名里找对应概念，再去 `resource/tasks/tasks.json` 查它的 roi 和识别方式，比盲点稳。

## 9.5 模板库：学一次，之后本地找（0 token）

**机制**（`maa_learn` / `maa_match`）：

```text
maa_learn {name:"home_terminal", x:860, y:170, w:190, h:120}   # 存灰度 PNG 到 D:\dddddds\maa-templates
maa_match {name:"home_terminal", rx:700, ry:120, rw:600, rh:400}  # 归一化互相关，返回 score + 中心
→ score 0.99 → 在，中心 (955,230)；score 0.35 → 不在
```

配 `maa_tap {x: cx, y: cy}` 就能点，**不用再靠眼睛估坐标**。

### 已学的「英文大字主题」（Terminal / Squads / Operator / Store / Mission / Base，2026-12-05 实测）

| 模板 | 框 | 中心 | 匹配分 |
|---|---|---|---|
| theme2_terminal | 860,170,190,120 | 955,230 | 0.99 |
| theme2_squads | 700,320,200,110 | 800,375 | 0.96 |
| theme2_operator | 920,320,200,110 | 1020,375 | 0.82（干员立绘在动，偏低） |
| theme2_store | 750,440,220,80 | 860,480 | 0.97 |
| theme2_recruitment | 930,455,160,70 | 1010,490 | 0.98 |
| theme2_headhunt | 1080,455,160,70 | 1160,490 | 1.00 |
| theme2_mission | 700,555,200,70 | 800,592 | 0.92 |
| theme2_base | 900,555,230,70 | 1015,590 | 1.00 |
| theme2_depot | 1120,540,150,60 | 1195,570 | 0.99 |

**正负样本区分度**：同一个模板在正确 ROI 里 0.96，在错误 ROI 里 **0.35**——阈值 0.75 以下基本可以判定"不在"。

**注意**：
- 换主题 / 换分辨率 / 窗口尺寸变了 → **模板作废，要重学**（和 dsh-game-stack 的 `cv_*` 边界一样）。
- 模板带背景：选框时把按钮完整框住、别把大片会变的立绘包进去（operator 0.82 就是这个原因）。
- 全屏搜一次 2.6 秒，给准 ROI 能压到 0.3-0.6 秒。

## 10. 通用纪律
1. **认屏优先**：先截图，说出"我在哪一屏"，再动手。
2. **左上 45,38 是万能返回**（实测有效）；但连按 3 次会触发退出游戏确认。
3. 剧情页右上「跳过 ▶」(1160,52) → 弹「是否跳过剧情?」→ 点 ✓ (795,461)。
4. 弹窗 ✕ 一般在 (444,495)，✓ 在 (644,495) 或 (795,461)，看截图确认。
5. 加载期间截图可能是黑屏或 48KB 小图，等 1-2 秒再截。
