# MAA bridge

## What it is

Wraps MAA's (MaaAssistantArknights) **core** C API as DSH tools so the model can actually drive
Arknights inside the emulator:

- the WPF GUI (`MAA.exe` / `MAA.dll`) is never started;
- the MAA install is never modified — `installDir` points at a **copy** of the distribution
  (`D:\dddddds\maa-runtime`, copied from the original folder, which stays untouched);
- the work happens in the bundled `maa-worker.ps1`: PowerShell 5.1 + P/Invoke into `MaaCore.dll`,
  a long-lived child process, JSON line protocol, callbacks queued, failures turned into readable text.

## Tools

| Tool | What it does |
|---|---|
| `maa_status` | Core version, install dir, resources loaded, emulator connected |
| `maa_connect` | `AsstConnect`: MuMu12 at `127.0.0.1:16384` by default, adb from the install; waits for `AsstConnected` |
| `maa_shot` | Eyes: `AsstAsyncScreencap` + `AsstGetImage` into a PNG (1280x720) for `read_image` |
| `maa_tap` | Hand: tap at a **screenshot** coordinate; `via:"minitouch"` switches to real touch |
| `maa_swipe` | Hand: swipe for lists, page changes, camera pulls |
| `maa_drag` | Real drag: press-and-hold, step, release over minitouch — for dragging operators and list items |
| `maa_longpress` | Long press over minitouch: operator details, holding a skill |
| `maa_key` | Hand: Android key event, 4 = back, 3 = home, 187 = tasks |
| `maa_screen` | Reports device vs screenshot size (1920x1080 vs 1280x720, 1.5x) |
| `maa_task` | Let MAA play: `AsstAppendTask` + `AsstStart`, drains callbacks while it runs (guarded) |
| `maa_guard` | Inspect or change the safety guard: status / add (a forbidden rectangle) / remove / mode |
| `maa_reset` | Destroy the instance and reconnect: **clears the task queue** (the C API cannot cancel queued tasks) |
| `maa_stop` | `AsstStop`, keeps the connection |
| `maa_logs` | Read the callback queue |

## Safety guard (on by default)

MAA only exposes the resource-burning knobs through task parameters; this plugin closes them:

| Guard | Rule | Why |
|---|---|---|
| Originite prime | `Fight.stone = 0` | never convert prime to sanity |
| Sanity potions | `Fight.medicine = 0` | never drink potions |
| Farm count | `Fight.times ≤ 10` | no 99-run queues |
| Expedited plans | `Recruit.expedite = false` | no expedited recruitment |
| Recruit count | `Recruit.max_times ≤ 4` | bounded |
| Credit store | `Mall.shopping = false` by default | browsing only unless `allowRisky` |
| Rewards | `Award.awards = ["daily","mail"]` | no limited-item claiming |
| **Gacha** | MAA has no gacha task; the main-screen 「干员寻访」 button is a **forbidden rectangle** — tap/drag/long-press are refused | `maa_guard add` |

`maa_task` reports exactly what the guard changed, and `allowRisky: true` skips it for one call.

A runtime skill **`game-player`** is registered as well (`skills/game-player/SKILL.md`): the
observe → identify screen → act → observe loop, common Arknights screens, coordinate rules, and a
failure checklist.

## Two input channels

| Channel | How | Strength | Used for |
|---|---|---|---|
| `adb` (default) | `adb shell input tap/swipe/keyevent` | no setup, fast per call | buttons, short swipes, back key |
| `minitouch` | binary MAA pushed to `/data/local/tmp/<uuid>`, plugin keeps a `-i` session | **real touch**, exact down/move/up timing | drags, long press, gestures that must "grab" |

Calibrated mapping on this machine: the touch panel is **portrait 1080x1920** while the game runs
**landscape 1920x1080**, so `landscape(X,Y) → panel(Y, 1920 − X)`. Callers always pass screenshot
coordinates (1280x720); the plugin does both conversions.

## Two modes, do not mix them

- **The model plays** (`maa_shot` → decide → `maa_tap` / `maa_swipe` / `maa_key` → `maa_shot`):
  MAA is only eyes and hands; every decision stays with the model.
- **MAA plays** (`maa_task`): daily routines and farming handled by MAA's task chain.

## Verified

| Check | Result |
|---|---|
| `node scripts/smoke.mjs` | 7/7: v6.23.3 loaded, connect succeeded, 1239KB screencap, `Connected` / `ResolutionInfo` / `EmulatorFPS` callbacks |
| `node scripts/smoke.mjs --task` | `StartUp` appended, started, reached **AllTasksCompleted**; the game returned to the home screen |
| Model-driven loop | Home → 终端 → DS-6 stage detail → back arrow → event page → two back keys → home, each step confirmed by a fresh screenshot |
| minitouch calibration | landscape (40,40) → panel (40,1880) tapped the back arrow and **actually went back**, which pinned `(Y, 1920−X)` |
| Base collection (menu goal) | Entered the base, found the yellow collect arrows, tapped (295,278) and (197,382); notifications went 7→6→5 and the arrows disappeared |
| **Live drill battle** | Terminal → main story 17-18 → 演习 → formation screen (DRILL PLAN) → start → skip story → **dragged a Vanguard from the operator bar onto the blue tile, COST 12→43** → finished the run |
| Guard checks | `Fight {times:99, stone:5, medicine:3}` with `run:false` returned "stone 0; medicine 0; times 99→10"; a tap on the 「干员寻访」 rectangle was **refused**; `maa_reset` cleared the queued task |

Parameter gotcha: `StartUp` with `{}` makes the core log `append_task | invalid params: {}` and do
nothing — pass `{"client_type":"Official"}`.

## Common tasks

```jsonc
{"type":"StartUp","params":{"client_type":"Official"}}
{"type":"Fight","params":{"stage":"DS-6","times":1,"medicine":0,"stone":0}}
{"type":"LinkStart","params":{}}
```

## Known limitations

- **It really plays your account**: clicks, sanity, originite prime — whatever the params allow.
- **Only one MAA may drive one emulator**: close the MAA GUI first, or adb and the input channel fight.
- **`installDir` must be a complete distribution**: `MaaCore.dll` + `resource/` + `adb/`.
  `AsstLoadResource` takes the **install root** (it appends `resource`); passing `...\resource` fails
  with `Resource path not exists: ...\resource\resource`.
- **The core writes logs into installDir** (`<installDir>\debug\asst.log`), so point it at the copy.
- **Windows only**.
- **`maa_shot` uses a fixed 16MB buffer**: "pass NULL to learn the size" is unreliable in this build
  (it returns a huge value).
- **Coordinate space**: `wm size` reports MuMu's portrait panel (1080x1920) while the game surface is
  landscape (1920x1080) and the MaaCore screenshot is 1280x720. The worker aligns the device size with
  the screenshot orientation before scaling, so callers always pass screenshot coordinates.
- **`adb shell input tap` is a synthetic touch**: fine for buttons, but a drag is read as a horizontal
  swipe (it slid the squad tabs on the formation screen). Dragging and long press must go through
  `via:"minitouch"` or `maa_drag`.
- **The minitouch panel is portrait**: `wm size` reports 1080x1920 while screenshots are 1280x720, and
  the two differ by a 90° rotation. `toPanel()` scales to 1920x1080 first, then rotates. Hard-coding the
  panel size puts every tap in the wrong place.
- **The worker idles out after 10 minutes** and loses the connection; every tool call re-checks
  `connected` and reconnects from the configured address, so no manual reconnect is needed.

## Rollback

Disable `dsh-maa` in Settings → Plugins, or remove the bundle row. The workspace copy
`D:\dddddds\maa-runtime` (648MB) can be deleted; the original install stays as it was.
