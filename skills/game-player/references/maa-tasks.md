# MAA 任务速查（这个插件能替你干什么）

> 数据来源：`D:\dddddds\maa-runtime\resource\tasks\tasks.json`（1114 个 taskid）+ 实测。
> 只有列在这里的类型能传给 `maa_task`；其余会被白名单直接拒绝。

## 1. 任务类型总表

| type | 中文 | 干什么 | 关键参数 | 本项目护栏 |
|---|---|---|---|---|
| `StartUp` | 开始唤醒 | 打开游戏 → 登录 → 回主界面 | `client_type`: `Official` / `Bilibili` / `txwy` / `YoStarEN`… | 自动补 `Official` |
| `CloseDown` | 关闭游戏 | 结束后台 | — | — |
| `Fight` | 刷关 | 进关 → 编队 → 打 → 结算 → 循环 | `stage`（如 `1-7`、`CE-6`、`17-18`）、`times`、`medicine`、`stone`、`drops` | `stone=0`、`medicine=0`、`times≤10` |
| `Recruit` | 公开招募 | 识别标签 → 选 → 招募 | `max_times`、`expedite`、`refresh`、`level3/4/5` 策略 | `expedite=false`、`max_times≤4` |
| `Infrast` | 基建 | 换班、收菜、用无人机 | `facility`、`drones`、`threshold`、`replenish` | 不限制（不花稀有资源） |
| `Mall` | 信用商店 | 用信用点买东西 | `shopping`、`buy_first`、`blacklist`、`force_shopping_if_credit_full` | `shopping=false`（只逛不买） |
| `Award` | 领取奖励 | 日常/周常/邮件 | `awards`（`daily`/`mail`/`orundum`/`limited`） | 默认只 `daily`+`mail` |
| `Roguelike` | 集成战略 | 自动打 Roguelike | `theme`、`mode`、`starts_count`、`investments_count`、`squad`… | 原样透传 |
| `Copilot` | 自动战斗（作业） | 按 JSON 作业打指定关 | `stage_name`、`filename` 或 `copilot_list` | 原样透传 |
| `SSSCopilot` | 保全派驻作业 | 同上，保全派驻 | 同上 | 原样透传 |
| `Reclamation` | 生息演算 | 自动刷生息演算 | `theme`、`mode`… | 原样透传 |
| `Depot` | 仓库识别 | 只读：认仓库里的材料 | — | 只读 |
| `OperBox` | 干员盒识别 | 只读：认你有哪些干员 | — | 只读 |
| `Custom` | 自定义任务 | 按 JSON 定义识别+动作 | `task_names` | 原样透传 |
| `SingleStep` | 单步 | 只跑一个 taskid | `type` | 原样透传 |
| `VideoRecognition` | 视频识别 | 看录像认关卡 | — | 原样透传 |
| `LinkStart` | 一键长草 | 唤醒+刷关+基建+信用+招募+奖励 串起来 | 子项开关 | 整体透传；子任务里的源石/药剂仍受 `Fight` 护栏影响**仅当 type=Fight 时** |

> 注意：`LinkStart` 是一条链，护栏只按 `type` 匹配到 `Fight`/`Recruit` 这些**顶层类型**；
> 链内部有没有花源石的步骤，取决于你在 `LinkStart` 的 params 里怎么配。跑之前先 `maa_task {type:"LinkStart", run:false}` 看参数。

## 2. 常用组合

```jsonc
// 只唤醒，不动任何资源
{"type":"StartUp","params":{"client_type":"Official"}}

// 刷 1-7 三次（不烧源石不喝药）
{"type":"Fight","params":{"stage":"1-7","times":3}}

// 基建换班 + 收菜
{"type":"Infrast","params":{}}

// 只领奖励，不碰商店
{"type":"Award","params":{"awards":["daily","mail"]}}

// 抄作业（需要关卡名 + 作业码/文件）
{"type":"Copilot","params":{"stage_name":"17-18","filename":"<作业码>"}}
```

## 3. 参数怎么查

MAA 的完整参数定义在它的 GUI 源码里，不在 resource 里。能查的是**识别逻辑**：
`resource/tasks/tasks.json` 的 1114 个 taskid 描述「MAA 在哪个 roi、用什么模板/OCR 认这个按钮」。
比如：

- `StartButton1`：OCR 认「开始行动/开始作战/开始推演」，roi `[1010,625,260,61]`
- `StartButton2`：模板 `StartButton2.png`，roi `[1000,350,220,340]`（编队页那个开始）
- `ReturnButton`：`Return.png`，roi `[0,0,180,80]`
- `SideStoryStage`：OCR，roi `[0,60,1280,550]`（活动关卡名）
- `EnterEpisodeNew` / `00@…17@EnterEpisodeNew`：主线各章入口
- `Copilot@SkipThePreBattlePlotConfirm`：跳过剧情确认

要找某个界面元素：`grep -i "关键词" maa-runtime/resource/tasks/tasks.json`。

## 4. 什么时候不要用 maa_task

| 情况 | 用什么 |
|---|---|
| 卫戍协议、集成战略里的临场决策 | `maa_shot` + `maa_tap` / `maa_drag`（MAA 没有对应任务） |
| 只想点两下看看 | 手眼工具，别启动任务链 |
| 任务参数不确定 | `run:false` 先追加，看返回的护栏提示，再 `maa_reset` 清队列 |
| 想问"这游戏现在在哪一屏" | `maa_shot` + 界面地图（`arknights-ui-map.md`） |
