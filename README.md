# dsh-maa

> 让 DeepSeek Harness（DSH）**自己看画面、自己点、自己打明日方舟**的插件。
> 不是让 MAA 跑任务链——是把 MAA 的**眼睛和手**借给模型。

基于 [MAA](https://github.com/MaaAssistantArknights/MaaAssistantArknights) 的 MaaCore C API，
用 PowerShell 做常驻 worker，27 个工具，无 npm 依赖、不启动 MAA GUI。

---

## 它能干什么

| 通道 | 截图 | 点 | **拖拽** | 需要窗口前台 | 说明 |
|---|---|---|---|---|---|
| **模拟器**（MuMu / adb） | 266ms | ✅ | ✅ | ❌ **不需要** | **全能力**，最小化也能操作 |
| **PC 端**（鹰角官方客户端 / Win32） | 62ms | ✅ | ❌ 架构上做不到 | ✅ 需要 | 只能看和点 |

> **拖拽为什么 PC 端不行**：MaaCore 的 C API 只暴露 `AsstAsyncClick`（而且这个接口一调就崩），
> swipe 的实现在 `MaaWin32ControlUnit.dll` 的 C++ vtable 里（`unit_touch_down/move/up`），
> C API 够不到。自己注入 `mouse_event` / `SendInput` 也不行——游戏走 DirectInput，收不到注入的移动。
> 模拟器的 adb 通道反而没这个问题：`adb shell input swipe` 是带时间戳的连续触摸序列，游戏认。

## 能力清单（27 个工具）

| 组 | 工具 |
|---|---|
| 连接 | `maa_status` `maa_switch` `maa_connect` `maa_attach` `maa_doctor` |
| 看 | `maa_shot` `maa_screen` `maa_logs` |
| 点 | `maa_tap` `maa_longpress` `maa_key` |
| 拖滑 | `maa_swipe` `maa_drag` `maa_deploy` `maa_stick` |
| 批处理 | `maa_do` `maa_buy` `maa_enter_sovereign` |
| 模板 | `maa_templates` `maa_learn` `maa_match` |
| 任务 | `maa_task` `maa_stop` `maa_reset` `maa_guard` |
| 节奏 | `maa_pause` `maa_step` |

几个值得说的：

- **`maa_do`** —— 一次调用跑多步（tap/dblclick/swipe/wait/key），**中间不截图**，只在最后可选截一张。
  把"每动一下截一次图"的 1.5~3k token 压到 1 张。
- **`maa_match`** —— 本地归一化互相关找图标，**0 token**。正样本 0.96 / 负样本 0.35，区分度够用。
- **`maa_tap`** —— 点完自动抓指纹对比，报"变了 N/40 格"，没变就偏移补点一次。
- **`maa_doctor`** —— 10 项自检（内核/资源/连接/窗口/焦点/分辨率/截图耗时/模板/manifest），每项带修复提示。

## 安装

```text
1. 把本仓库放到 D:\dddddds\plugins\dsh-maa（或任意目录）
2. 在 DSH profile 的 package.json 里加 link 依赖 + bundles 条目：
   "dependencies": { "dsh-maa": "link:D:/dddddds/plugins/dsh-maa" }
   "dsh": { "profile": { "bundles": [ ..., "dsh-maa" ] } }
3. 准备 MAA 资源：把 MAA 发布包解压到某处（如 D:\dddddds\maa-runtime），
   在 cordis.patch.yml 里把 installDir 指过去
4. 重启 DSH（或 disable → enable 插件）
```

**前提**：Windows；MAA 发布包（含 `MaaCore.dll` + `resource/`）；模拟器或 PC 客户端；
PC 端需要 **DSH 以管理员身份运行**。

## 三步上手

```text
maa_doctor          # 10 项自检，每项带修复提示
maa_templates       # 有哪些现成图标模板（含"这个是哪个按钮"）
maa_switch          # 连上（默认优先模拟器；模拟器没开才退回 PC）
```

然后：

```text
maa_shot → read_image        # 看
maa_tap {x,y}                # 点（自动校验）
maa_swipe {x1,y1,x2,y2}      # 拖（模拟器）
```

## 实战：卫戍协议（卡牌塔防）四步部署

```text
maa_switch {mode:"emulator"}                    # 拖拽只有模拟器能行
maa_enter_sovereign {from:"home"}               # 一键进局：终端→卫戍→独立模拟→三屏→进局
maa_buy {cardX:830, cardY:635,
         charX:835, charY:470,                  # 角色【脚】的位置
         cellX:530, cellY:420}                  # 目标格子
```

`maa_buy` 内部四步：双击买卡 → 点「确认购买」→ 拖进格子（等吸附）→ 再拖一小段定朝向。
成功判据：`剩余可放置角色` 数字 −1、角色站在格子上有朝向箭头。

## 文档

装好后技能 `game-player` 自带这些（路径会被自动改写成绝对路径）：

| 文件 | 内容 |
|---|---|
| `references/TOOLS.md` | 27 个工具手册，按「你想干什么」分组 + 四条铁律 + 排错表 |
| `references/QUICKSTART.md` | 接手流程与三条硬前提 |
| `references/arknights-ui-map.md` | 界面地图（含实测坐标 + MAA 识别锚点对照） |
| `references/sovereign-protocol.md` | 卫戍协议：官方四页签规则 + 难度/赛季 + 四步部署 + 踩过的坑 |
| `references/maa-tasks.md` | MAA 任务类型与参数 |

## 已知边界（都是踩出来的，没藏着）

| 项 | 状态 |
|---|---|
| PC 端拖拽 | ❌ 架构限制（C API 没有 swipe） |
| PC 端任务链 | ⚠️ 16:10 分辨率会报 `UnsupportedResolution`，识别会飘 |
| 模板 | ❌ 换主题/分辨率/窗口尺寸要重学 |
| 卫戍协议 | 能进局、买人、部署、过回合；**没打通过完整一局** |
| 出售/冻结/刷新 | 坐标已知，未实测 |
| 3 选 1 决策事件 | 只从官方规则知道有「悬赏」类型，未实测 |
| 语音/弹幕/OBS | 不做，本项目只管"看+动手" |

## 与其他项目的关系

- **不是** [MAA GUI](https://github.com/MaaAssistantArknights/MaaAssistantArknights) 的替代品：跑日常/刷关/抄作业请直接用 GUI。
- **不是** [Maa-Agent](https://github.com/TURLEing/Maa-Agent) 的替代品：那个是 Python CLI，强在干员档案与在线抄作业；
  本项目是 DSH 原生插件，强在"任意界面都能看和点"+本地模板匹配。
- 借鉴了 [dsh-game-stack](https://github.com/yuanstarstar/dsh-game-stack) 的两个想法：
  差异网格（判断"页面跳了"还是"只是高亮"）、感知编译器思路（本地识别替代反复问模型）。

## License

MIT
