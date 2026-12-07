# dsh-maa 工具手册（27 个）

> 按「你想干什么」找工具。参数只列关键项，其余看工具自己的 description。
> 坐标一律是**截图坐标（1280×720）**，插件内部自己换算成设备/物理像素。

---

## 0. 四条铁律（先记住，能省掉 90% 的坑）

1. **PC 端只能看和点，不能拖。** 要拖拽（放干员/拖卡牌）必须 `maa_switch {mode:"emulator"}`。
2. **拖拽用 `maa_swipe`，不要用 `maa_drag`。** 卫戍协议里 minitouch 拖不动角色，adb swipe 行。
3. **模拟器通道不需要前台。** 实测：MuMu 窗口**最小化**状态下 `maa_swipe` 照样拖成功
   （`剩余可放置角色` 8→7、角色站上格子带朝向箭头）。"必须有前台焦点"只针对 **PC 端 Win32 真鼠标**
   ——而那条路在前台也拖不动（试了 6 次，DirectInput 收不到注入的移动）。
4. **点完一定看返回的「变了 N/40 格」。** < 2 格 = 基本没动（坐标错 / 元素不可点 / PC 端没焦点）。

---

## 1. 连接（先跑这一段）

| 工具 | 用法 | 说明 |
|---|---|---|
| `maa_status` | 无参 | 内核版本、安装目录、资源是否加载、是否已连 |
| `maa_switch` | `{mode:"auto"\|"pc"\|"emulator"}` | **首选**。auto=有游戏窗口就 attach PC，否则连模拟器 |
| `maa_connect` | `{address:"127.0.0.1:16384"}` | 只连模拟器 |
| `maa_attach` | `{hwnd}` 或 `{title:"明日方舟"}` | 只连 PC 端；建议带 `{screencap:16, mouse:256, keyboard:2}` |
| `maa_doctor` | 无参 | **接手第一件事**：10 项自检 + 修复提示 |

**首次调用任何 maa_* 工具时会自动试一次连接**（PC 优先 → 模拟器），失败不报错。

PC 端前提：客户端开着 + DSH 以**管理员**运行 + 窗口有**前台焦点**。
`maa_doctor` 的 `foreground` 项会直接告诉你焦点在不在。

---

## 2. 看

| 工具 | 用法 | 说明 |
|---|---|---|
| `maa_shot` | `{path?}` | 截一张 1280×720 的图，返回路径。**接着用 read_image 看** |
| `maa_screen` | 无参 | 只报设备分辨率和截图分辨率 |
| `maa_logs` | `{limit?}` | 拉 MaaCore 的回调日志（判断上一步到底发生了啥） |

---

## 3. 点

| 工具 | 用法 | 说明 |
|---|---|---|
| `maa_tap` | `{x, y, clicks?, verify?}` | 点一下。`clicks:2`=双击；`verify:true`（默认）会点完自动校验"变了 N/40 格"，没变就偏移补点一次 |
| `maa_longpress` | `{x, y, ms}` | 长按（模拟器） |
| `maa_key` | `{code:4}` | 安卓按键：4=返回，3=主页，187=任务键 |

**双击的坑**：卫戍协议买卡要双击，但双击后弹的是**详情面板 + 「确认购买」**，不是直接买。

---

## 4. 拖 / 滑

| 工具 | 用法 | 说明 |
|---|---|---|
| `maa_swipe` | `{x1,y1,x2,y2, ms?, holdMs?, dropMs?}` | **模拟器走 adb swipe，PC 端走真鼠标**。抓取类手势 `holdMs:300`、`dropMs:400` |
| `maa_drag` | `{x1,y1,x2,y2, holdMs?, ms?}` | minitouch 真触摸。**卫戍协议里拖不动角色**，别用 |
| `maa_deploy` | `{cardX,cardY,cellX,cellY,direction}` | 普通关卡放干员（拖卡 → 拖朝向） |
| `maa_stick` | 见工具描述 | 「划火柴」近似：暂停→拖→恢复 |

**为什么 swipe 行、drag 不行**：`adb shell input swipe` 是带时间戳的连续触摸序列，游戏对"拖到格子被吸附"的判定对它更宽容。

---

## 5. 批处理与连招（省 token 的关键）

| 工具 | 用法 | 说明 |
|---|---|---|
| **`maa_do`** | `{steps:[...], shot?, verify?}` | **一次跑多步，中间不截图**。steps 支持 `tap / dblclick / swipe / wait / key / shot`。最后可选截一张 + 报首尾差多少格 |
| **`maa_buy`** | `{cardX,cardY, charX,charY, cellX,cellY, shot?}` | 卫戍协议四步连招：双击买 → 确认购买 → 拖进格 → 定朝向 |
| **`maa_enter_sovereign`** | `{from:"home"\|"sovereign"\|"difficulty", shot?}` | 一键进卫戍协议局内（5 步约 18 秒，只出 1 张图） |

`maa_do` 示例（买卡 + 关公告 + 截图，一次调用）：

```json
{"steps":[
  {"op":"dblclick","x":830,"y":635},
  {"op":"wait","ms":700},
  {"op":"tap","x":835,"y":600},
  {"op":"wait","ms":900}
],"shot":"D:/dddddds/maa-shots/x.png"}
```

---

## 6. 模板（本地识别，0 token）

| 工具 | 用法 | 说明 |
|---|---|---|
| `maa_templates` | 无参 | 列出所有模板 + manifest 里"这个名字是什么图标、干什么用" |
| `maa_learn` | `{name, x, y, w, h}` | 把当前画面的一块存成模板（灰度 PNG，存 `D:\dddddds\maa-templates`） |
| `maa_match` | `{name, rx?, ry?, rw?, rh?}` | 本地 NCC 找它，返回 `score` + 中心 `cx,cy` |

判据：**score ≥ 0.9 在；0.75–0.9 可能在；< 0.75 不在**。

用法示例：

```text
maa_match {name:"theme2_base", rx:700, ry:500, rw:580, rh:220}
→ score 1.0 → 在，中心 (1015,590)
maa_tap {x:1015, y:590}
```

**边界**：换主题 / 换分辨率 / 窗口尺寸变了 → 模板作废，要 `maa_learn` 重学。
选框别把会动的东西（立绘、动画）包进去。

---

## 7. 让 MAA 自己跑任务

| 工具 | 用法 | 说明 |
|---|---|---|
| `maa_task` | `{type:"StartUp", params:{}, waitSec?}` | 追加并启动一个 MAA 任务（StartUp / Fight / Recruit / Infrast / Mall / Award / Copilot） |
| `maa_stop` | 无参 | 停当前任务 |
| `maa_reset` | 无参 | 销毁并重建实例（清空任务队列） |
| `maa_guard` | `{action:"status"\|"add"\|"remove"\|"mode"}` | 安全护栏：不花源石/药剂/加急、信用商店只逛不买、禁区矩形 |

**护栏默认生效**：`Fight` 强制 `stone=0 / medicine=0 / times≤10`；`Recruit` 禁加急；
「干员寻访」在禁区里，点/拖都会被拒绝。要跳过必须显式 `allowRisky:true`。

**PC 端跑任务链会报 `UnsupportedResolution`**（16:10 不是 16:9），识别会飘——任务链建议走模拟器。

---

## 8. 战斗节奏辅助

| 工具 | 用法 | 说明 |
|---|---|---|
| `maa_pause` | `{x?, y?}` | 点右上暂停（方舟没有键盘暂停） |
| `maa_step` | `{pickX,pickY,dropX,dropY}` | **给"想得慢"的模型用**：解冻→0.5 秒内拖一个干员→立刻再暂停。暴露时间 <1 秒 |

---

## 9. 典型场景速查

### 场景 A：第一次接手，什么都不知道

```text
maa_doctor → maa_templates → maa_switch {mode:"auto"} → maa_shot → read_image
```

### 场景 B：想让它自己玩卫戍协议

```text
maa_switch {mode:"emulator"}          # 拖拽只有模拟器能行
maa_enter_sovereign {from:"home"}     # 一键进局
maa_shot                              # 看手牌和角色栏
maa_buy {cardX:830, cardY:635, charX:835, charY:470, cellX:530, cellY:420}
maa_do {steps:[{op:"tap",x:1210,y:115},{op:"wait",ms:1200},{op:"tap",x:935,y:462}]}  # 准备就绪+确认
```

### 场景 C：只想知道"现在在哪一屏"

```text
maa_shot → read_image            # 最直接
maa_match {name:"theme2_terminal"}  # 已知模板时更快（0 token）
```

### 场景 D：跑日常

```text
maa_task {type:"StartUp"}   # 开始唤醒（PC 端要 16:9）
maa_task {type:"Fight", params:{stage:"CE-6", times:3}}
maa_task {type:"Infrast"}
```

---

## 10. 排错速查

| 现象 | 原因 | 处理 |
|---|---|---|
| `cannot probe screenshot size` | controller 坏了 | 重新 `maa_switch` 或 `maa_attach` |
| `AsstGetImage returned no data` | 同上 | 同上 |
| `点了返回「40 格里几乎没变」` | 窗口没焦点 / 坐标错 / 元素不可点 | `maa_doctor` 看 foreground；重新 `maa_shot` 定位 |
| `maa_match` 分数 0.3–0.6 | 换主题了 / 模板过期 | `maa_learn` 重学 |
| `绑定失败：AttachWindow 返回成功但 Connected 仍为 false` | 窗口已关/最小化 | 启动客户端再 attach |
| 拖拽没反应 | 用了 minitouch / 目标格是障碍物 | 换 `maa_swipe`；换格子地砖 |
| `not connected: run connect first` | 空闲回收杀了 worker | 再调一次工具（会自动重连） |
