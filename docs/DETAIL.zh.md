# MAA 明日方舟 / MAA bridge

## 它是什么

把 MAA（MaaAssistantArknights）**内核**的 C 接口接成 DSH 工具，让模型能真的操作模拟器里的明日方舟：

- 不启动 MAA 的 WPF 界面（`MAA.exe` / `MAA.dll` 一律不碰）；
- 不改 MAA 的任何文件——`installDir` 指向的是**发行版副本**（本机：`D:\dddddds\maa-runtime`，从
  `D:\新建文件夹\MAA-v5.6.2-win-x64` 复制而来，原目录保持原样）；
- 真正干活的是包里的 `maa-worker.ps1`：PowerShell 5.1 + P/Invoke 调 `MaaCore.dll`，常驻子进程、
  JSON 行协议、回调进队列、失败都变成可读文本。

## 工具

| 工具 | 作用 |
|---|---|
| `maa_status` | 内核版本、安装目录、资源是否加载、是否已连模拟器 |
| `maa_connect` | `AsstConnect`：默认 MuMu12 @ `127.0.0.1:16384`，adb 用安装目录自带那份，等 `AsstConnected` |
| `maa_shot` | 眼睛：`AsstAsyncScreencap` + `AsstGetImage` 存 PNG（1280x720），返回路径给 `read_image` |
| `maa_tap` | 手：在**截图坐标**上点一下；`via:"minitouch"` 切真触摸 |
| `maa_swipe` | 手：滑动（列表、切页、拉视角）；同样支持 `via` |
| `maa_drag` | **真拖拽**：长按抓取 → 分步移动 → 松开（minitouch），用于拖干员、拖列表项 |
| `maa_longpress` | 长按（minitouch）：看干员详情、长按技能 |
| `maa_key` | 手：安卓按键，4=返回 / 3=主页 / 187=任务键 |
| `maa_pause` | 战斗中暂停/继续（点右上 `1205,45`）；暂停后画面出现 PAUSE，干员条仍在 |
| `maa_stick` | 「划火柴」近似：点暂停→拖干员→恢复。**实测游戏内暂停会吃掉拖拽手势**，真 0 帧要用 MuMu 的 F 时停 + W 宏（配 `dt_key`） |
| `maa_screen` | 报一次设备与截图的尺寸关系（设备 1920x1080，截图 1280x720，缩放 1.5x） |
| `maa_task` | 让 MAA 自己干：`AsstAppendTask` + `AsstStart`，边跑边收回调（受安全护栏约束） |
| `maa_guard` | 看/改安全护栏：status / add（加禁区矩形）/ remove / mode（开关 safeMode） |
| `maa_reset` | 销毁实例并重连：**清空任务队列**（C API 没法取消排队任务，只能重建） |
| `maa_stop` | `AsstStop`，不断连接 |
| `maa_logs` | 读回调队列（`what` / `details` 摘要） |

## 安全护栏（默认开）

「别把账号里的值钱东西烧掉」这件事，MAA 自己只在任务参数里给口子，这里逐项堵上：

| 护栏 | 规则 | 说明 |
|---|---|---|
| 源石 | `Fight.stone = 0` | 不用源石换理智 |
| 理智药剂 | `Fight.medicine = 0` | 不喝药剂 |
| 刷关次数 | `Fight.times ≤ 10` | 防止一次排 99 次 |
| 加急许可 | `Recruit.expedite = false` | 招募不用加急 |
| 招募次数 | `Recruit.max_times ≤ 4` | 防连招 |
| 信用商店 | `Mall.shopping = false`（默认只逛不买） | 要买必须显式 `allowRisky` |
| 奖励领取 | `Award.awards = ["daily","mail"]` | 只领日常/邮件 |
| **抽卡** | MAA 本身没有寻访任务；另外用**禁区矩形**挡住主界面「干员寻访」按钮，点/拖/长按一律拒绝 | `maa_guard add` |

- 想单次跳过：`maa_task` 传 `allowRisky: true`（返回文本里会写明跳过了哪条）。
- 护栏改了什么，`maa_task` 会在结果里明确列出（例如「不用源石换理智（stone 0）；次数从 99 收到 10」）。
- 任务类型还有白名单：不在 `TASK_TYPES` 里的名字直接拒绝。

另外注册了一个运行时技能 **`game-player`**（`skills/game-player/SKILL.md`）：把「看 → 认屏 → 动 → 再看」
这套循环、明日方舟界面套路、坐标约定与失败排查固化下来，模型可以直接调用。

## 两条输入通道

| 通道 | 实现 | 优点 | 用在 |
|---|---|---|---|
| `adb`（默认） | `adb shell input tap/swipe/keyevent` | 零准备、单次快 | 点按钮、短滑、返回键 |
| `minitouch` | MAA 推到 `/data/local/tmp/<uuid>` 的二进制，插件起常驻 `-i` 会话 | **真触摸**，按下/移动/抬起可精确控时 | 拖干员、长按、需要"抓住"的手势 |

坐标映射（本机实测校准，不是猜的）：触摸面板是**竖屏 1080x1920**，游戏画面是**横屏 1920x1080**，
所以 `横屏(X,Y) → 面板(Y, 1920 − X)`。调用方永远只给截图坐标（1280x720），插件负责两段换算。

## 两种玩法，别混

- **模型自己玩**（`maa_shot` → 判断 → `maa_tap` / `maa_swipe` / `maa_key` → 再 `maa_shot`）：
  MAA 只当眼睛和手，决策全在模型。适合临场操作、临时任务、探索。
- **MAA 自己玩**（`maa_task`）：把「开始唤醒 / 刷关 / 一键长草 / 抄作业」交给 MAA 的任务链，
  模型只下命令。适合固定日常。

## 已验证

| 验证 | 结果 |
|---|---|
| `node scripts/smoke.mjs` | 7/7：加载 v6.23.3、`AsstConnect` 成功、截图 1239KB、收到 `Connected` / `ResolutionInfo` / `EmulatorFPS` 回调 |
| `node scripts/smoke.mjs --task` | `StartUp` 追加 + 启动 + **AllTasksCompleted**；截图确认游戏从「DS-6 关卡选择」回到主界面 |
| 模型自玩闭环 | 主界面 → 终端 → DS-6 关卡详情 → 左上返回 → 活动页 → 两次返回键回主界面；每步截图确认 |
| minitouch 校准 | 横屏 (40,40) → 面板 (40,1880) 点左上返回，**真的退回了上一页**，据此确定 `(Y, 1920−X)` 映射 |
| 基建收菜（菜单型目标） | 自己进基建 → 看图找黄色收取箭头 → 点 (295,278) 与 (197,382) → 通知数 7→6→5、箭头消失，两次都生效 |
| **演习实战** | 终端 → 主线 17-18「灵魂悄然」→ 点「演习」→ 编队页（右下 DRILL PLAN）→ 开始行动 → 跳过剧情 → **战斗中从干员条把先锋拖上蓝格，COST 12→43**，随后 2 倍速打完结算 |
| 护栏实测 | `Fight {times:99, stone:5, medicine:3}` 只追加不启动 → 返回「stone 0；medicine 0；次数 99→10」；`maa_tap` 点主界面「干员寻访」坐标 → **被禁区拒绝**；`maa_reset` 清掉排队任务 |
| 暂停 / 划火柴实测 | DS-1 演习：`maa_pause (1205,45)` → 画面 PAUSE、干员条仍在；**暂停中拖拽失败**（遮罩一按就恢复，手势落到干员条打开赫默详情，COST 19→28、人未上场）→ 结论：游戏内暂停不能用来划火柴 |

关键参数（踩过才知道）：新版 `StartUp` 的 params 不能是 `{}`，否则内核日志直接写
`append_task | invalid params: {}` 并且什么也不做——要传 `{"client_type":"Official"}`。
`maa_task` 会把这个规律写进参数说明。

## 常用任务参数

```jsonc
// 开始唤醒（官服）
{"type":"StartUp","params":{"client_type":"Official"}}
// 刷一关：DS-6 打 1 次，不用药不吃石头
{"type":"Fight","params":{"stage":"DS-6","times":1,"medicine":0,"stone":0}}
// 一键长草（日常全套；会花理智）
{"type":"LinkStart","params":{}}
```

## 已知限制（写在前面）

- **会真的操作你的账号**：`maa_task` 会点屏幕、花理智、吃石头（看你传的参数）。跑之前确认参数。
- **同一时间只能有一个 MAA 在驱动同一个模拟器**：如果 MAA 图形界面正开着，先关掉，否则 adb 与
  输入通道会互相抢。
- **`installDir` 必须是完整发行版**：`MaaCore.dll` + `resource/` + `adb/` 缺一不可；
  `AsstLoadResource` 收的是**安装根目录**（它自己拼 `resource`），传成 `...\resource` 会报
  `Resource path not exists, path: ...\resource\resource`。
- **内核日志会写进 installDir**：`<installDir>\debug\asst.log`。所以别把 installDir 指到你在用的
  MAA 目录，指副本。
- **只有 Windows**：PowerShell + P/Invoke。
- **`maa_shot` 拿到的是 PNG 字节流**：`AsstGetImage` 的"缓冲区传 NULL 返回所需大小"在本版不可靠
  （会返回一个巨大的值），所以固定给 16MB 缓冲、超了就当失败。
- **坐标换算的坑**：`wm size` 在 MuMu 上报的是竖屏物理尺寸（1080x1920），而游戏画面是横屏
  （1920x1080）、MaaCore 的截图是 1280x720。worker 会把设备尺寸按截图方向对齐后再算缩放，
  所以 `maa_tap` 一律收**截图坐标**，不要自己乘系数。
- **`adb shell input tap` 是"模拟触摸"不是真触摸**：点按钮够用；拖拽会被游戏当成横向滑动
  （实测在编队页把队伍标签滑走了），所以拖拽/长按必须走 `via:"minitouch"` 或 `maa_drag`。
- **minitouch 面板是竖屏**：`wm size` 报 1080x1920，截图是 1280x720，二者之间还差一次
  90° 旋转；`toPanel()` 先换算到 1920x1080 再旋转，写死面板尺寸必然点偏。
- **worker 空闲 10 分钟会回收**，连接状态随之丢失；插件在每次调用前自查 `connected`，断了就按
  配置里的地址自动重连（`lastConnect` 或 bundle 的 config），所以不用手动再连。

## 回滚

设置 → 插件 → 关掉 `dsh-maa`；或删 bundle 行。工作区副本 `D:\dddddds\maa-runtime`（648MB）可整体删除，
原安装目录不受影响。
