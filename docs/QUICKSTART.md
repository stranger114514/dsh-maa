# 接手须知（新会话先读这一页）

> 这份文档存在的唯一目的：**别人（或另一个会话）拿到这套插件时，不用问、不用试错，几步就能动。**

## 0. 先跑一次自检（30 秒，替代所有猜测）

```text
maa_doctor          # 内核DLL / 资源 / tasks.json / 连接方式 / Connected / 窗口是否还在
                    # / PC端有没有前台焦点 / 分辨率换算比例 / 能不能截图(耗时) / 模板库 / manifest
                    # 每项都带 ✅ 或 ⚠️ 和修复提示
maa_templates       # 有哪些现成模板，以及"这个图标是什么、干什么用"
dt_windows          # 游戏窗口在哪（PC 端要 hwnd 时用）
```

`maa_doctor` 输出示例（没连的时候）：

```text
模式 none · 2 项需要注意
✅ core-dll: D:\dddddds\maa-runtime\MaaCore.dll
✅ resource-dir: ...
✅ version: v6.23.3
⚠️ connection-mode: none
     → not connected: maa_connect (adb) or maa_attach {title:...} (pc)
✅ templates: 9 png @ D:\dddddds\maa-templates
✅ template-manifest: D:\dddddds\maa-templates\manifest.json
```

## 1. 连上（一行搞定）

```text
maa_switch {mode:"auto"}       # 有游戏窗口就 attach PC（快），否则连模拟器
maa_switch {mode:"pc"}         # 强制 PC 端（自动找「明日方舟」窗口）
maa_switch {mode:"emulator"}   # 强制模拟器（127.0.0.1:16384）
```

**首次调用任何 maa_* 工具时会自动尝试一次**（PC 优先 → 退回模拟器），失败不报错，只是保持未连接。

两条通道的能力差别：

| | PC 端（Win32） | 模拟器（adb） |
|---|---|---|
| 截图 | 62ms | 266ms |
| 点 | ✅ | ✅ |
| **拖拽** | ❌ 架构限制（C API 没有 swipe） | ✅ minitouch 真触摸 |
| 前提 | 客户端开着 + DSH 以管理员运行 + 窗口有前台焦点 | 模拟器开着 + adb 端口对 |

PC 端建议参数：`{screencap:16, mouse:256, keyboard:2}`（MAA GUI 的默认组合；`mouse` 填 2 或 4 会被 MAA 自己禁用）。

连 PC 端的前提：**游戏客户端要开着**（`D:\Hypergryph Launcher\games\Arknights Game\Arknights.exe`），并且 DSH 以管理员运行。

## 2. 三条硬前提（不满足就是"点了没反应"）

1. **前台焦点只对 PC 端点击有意义**：`GetForegroundWindow()` 不是游戏窗口时，PC 端真鼠标点不下去
   （`maa_doctor` 的 `foreground` 项会告诉你）。
   **模拟器通道（adb）不需要前台**——实测 MuMu 最小化状态下 `maa_swipe` 照样拖成功。
2. **换主题 / 换分辨率 / 窗口尺寸变了 → 模板全部作废，要重学**。
3. **拖拽之后 controller 会失效**，工具会自动重连；如果还报 `cannot probe screenshot size`，手动 `maa_attach` 一次。

## 3. 认屏的标准动作

```text
maa_shot                       # 1280x720 截图，返回路径
read_image <path>              # 看画面
maa_match {name:"theme2_base"} # 本地 NCC 找它，返回 score + 中心
```

判据：**score ≥ 0.9 = 在；0.75–0.9 = 可能在；< 0.75 = 不在**。

## 4. 动手（坐标一律是截图坐标 1280×720）

| 想干什么 | 工具 |
|---|---|
| 点 | `maa_tap {x, y}` —— 自动校验"变了 N/40 格"，没变会偏移补点一次 |
| 点模板找到的位置 | `maa_match` 拿 `cx,cy` → `maa_tap {x:cx, y:cy}` |
| 拖（放干员 / 滚列表） | 模拟器 `maa_drag`；PC 端 `maa_swipe {holdMs:300, ms:800}` |
| 长按 | `maa_longpress`（模拟器） |
| 返回 | 模拟器 `maa_key {code:4}`；PC 端点左上角 |
| 让 MAA 自己跑日常 | `maa_task {type:"StartUp"}`（PC 端任务链要 16:9 才识别得准） |

## 5. 别做的事

- 别点「干员寻访」：禁区会拒绝（`maa_guard` 管着）。
- 别用源石/药剂刷关：`maa_task` 护栏强制 `stone=0 / medicine=0`。
- 同一坐标连点三次以上没反应就换坐标——第二次没动基本就是位置错了。
- 看到"画面已变化"要看变了**多少格**：< 2 格基本等于没动。

## 6. 卡住了怎么办

| 现象 | 原因 | 处理 |
|---|---|---|
| `cannot probe screenshot size` | controller 坏了 | 重新 `maa_attach` |
| `AsstGetImage returned no data` | 同上 | 重新 `maa_attach` |
| 点了返回「40 格里几乎没变」 | 窗口没焦点 / 坐标不对 | `maa_doctor` 看 `foreground`，再 `maa_shot` 重新定位 |
| `maa_match` 分数 0.3-0.6 | 换主题了 / 模板过期 | 重新 `maa_learn` |
| `not connected: run connect first` | 空闲回收杀了 worker | 直接再调一次工具（会自动重连） |
| 绑定失败说"返回成功但 Connected 为 false" | 窗口已关/最小化 | 启动客户端再 attach |

## 7. 游戏侧的地图

- `arknights-ui-map.md` —— 各屏元素坐标（含英文大字主题），MAA 的识别锚点
- `sovereign-protocol.md` —— 卫戍协议入口与模式
- `maa-tasks.md` —— MAA 任务类型与参数
