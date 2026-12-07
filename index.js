/**
 * dsh-maa — 把 MAA（MaaAssistantArknights）的 MaaCore C 接口接成 DSH 工具。
 *
 * 不启动 MAA 的 WPF 界面，也不改它的任何文件：只加载 MaaCore.dll，用官方 C API
 * （AsstLoadResource / AsstConnect / AsstAppendTask / AsstStart）驱动模拟器里的明日方舟。
 *
 * 真正的进程是 maa-worker.ps1（PowerShell + P/Invoke，零 npm 依赖）：
 * 常驻、JSON 行协议、回调进队列、失败都变成可读文本。
 */
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const name = 'dsh-maa'
export const inject = ['tools']

const HERE = path.dirname(fileURLToPath(import.meta.url))
const WORKER = path.join(HERE, 'maa-worker.ps1')
const IDLE_MS = 10 * 60 * 1000

const DEFAULTS = {
  installDir: 'D:\\dddddds\\maa-runtime',
  adb: '',
  address: '127.0.0.1:16384',
  connectConfig: 'MuMuEmulator12',
  shotDir: 'D:\\dddddds\\maa-shots',
  // 安全护栏：默认开。除了显式 allowRisky:true，任务参数会被强制收敛到"不花稀有资源"。
  safeMode: true,
  // 禁区矩形（截图坐标）：点/拖/长按落在里面就被拒绝。默认空——不同界面同一坐标含义不同，
  // 硬编码会误伤；用 maa_guard 按需加，例如主界面的「干员寻访」按钮。
  guardZones: [],
}

/**
 * 安全护栏规则表。MAA 自己没有"抽卡"任务，但它的任务参数里有一堆会花掉稀有资源的口子：
 * 源石换理智、理智药剂、招募加急许可、信用商店乱买。这里逐项收敛。
 * 每条规则返回 { params, notes } —— notes 会原样告诉模型"我改了什么"。
 */
const SAFE_RULES = {
  StartUp: (params) => {
    const p = { client_type: 'Official', ...params }
    return { params: p, notes: p.client_type ? [] : ['补 client_type=Official'] }
  },
  Fight: (params) => {
    const p = { ...params }
    const notes = []
    if (Number(p.stone) > 0) {
      p.stone = 0
      notes.push('不用源石换理智（stone 0）')
    } else if (p.stone === undefined) {
      p.stone = 0
    }
    if (Number(p.medicine) > 0) {
      p.medicine = 0
      notes.push('不喝理智药剂（medicine 0）')
    } else if (p.medicine === undefined) {
      p.medicine = 0
    }
    if (Number(p.times) > 10) {
      notes.push(`次数从 ${p.times} 收到 10`)
      p.times = 10
    }
    return { params: p, notes }
  },
  Recruit: (params) => {
    const p = { ...params }
    const notes = []
    if (p.expedite === true) {
      p.expedite = false
      notes.push('不用加急许可（expedite false）')
    } else if (p.expedite === undefined) {
      p.expedite = false
    }
    if (Number(p.max_times) > 4) {
      notes.push(`招募次数从 ${p.max_times} 收到 4`)
      p.max_times = 4
    }
    return { params: p, notes }
  },
  Mall: (params) => {
    const p = { ...params }
    const notes = []
    // 信用商店：默认只逛不买，买东西必须显式 allowRisky
    if (p.shopping === undefined) {
      p.shopping = false
      notes.push('信用商店只逛不买（shopping false）')
    }
    if (!Array.isArray(p.blacklist)) p.blacklist = []
    return { params: p, notes }
  },
  Award: (params) => {
    const p = { ...params }
    // 只领任务/邮件奖励，别去碰限时兑换类条目
    if (!Array.isArray(p.awards)) p.awards = ['daily', 'mail']
    return { params: p, notes: [] }
  },
}

const TASK_TYPES = [
  'StartUp', 'CloseDown', 'Fight', 'Recruit', 'Infrast', 'Mall', 'Award',
  'Roguelike', 'Copilot', 'SSSCopilot', 'Depot', 'OperBox', 'Reclamation', 'Custom',
  'SingleStep', 'VideoRecognition', 'LinkStart',
]

class Worker {
  constructor(installDir) {
    this.installDir = installDir
    this.proc = null
    this.buf = ''
    this.err = ''
    this.pending = new Map()
    this.next = 1
    this.queue = Promise.resolve()
    this.idle = null
    this.started = 0
  }

  get running() {
    return this.proc !== null && this.proc.exitCode === null
  }

  ensure() {
    if (this.running) return
    const proc = spawn(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-STA', '-File', WORKER, '-MaaDir', this.installDir],
      { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true },
    )
    this.proc = proc
    this.started = Date.now()
    proc.stdout.setEncoding('utf8')
    proc.stdout.on('data', (c) => this._onData(c))
    proc.stderr.setEncoding('utf8')
    proc.stderr.on('data', (c) => {
      this.err = (this.err + c).slice(-4000)
    })
    proc.on('error', (e) => {
      this._rejectAll(`maa worker spawn failed: ${e.message}`)
      this.stop()
    })
    proc.on('exit', (code) => {
      if (this.proc !== proc) return
      this.proc = null
      this._rejectAll(`maa worker exited code=${code}${this.err ? `: ${this.err.trim().slice(-300)}` : ''}`)
    })
    process.once('exit', () => {
      try {
        this.proc?.kill()
      } catch {}
    })
  }

  _onData(chunk) {
    this.buf += chunk
    if (this.buf.length > 4 * 1024 * 1024) {
      this.buf = ''
      this._rejectAll('maa worker output exceeded 4MB')
      this.stop()
      return
    }
    let i
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).trim()
      this.buf = this.buf.slice(i + 1)
      if (!line) continue
      let msg
      try {
        msg = JSON.parse(line)
      } catch {
        continue
      }
      if (msg && msg.id !== undefined && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id)
        this.pending.delete(msg.id)
        clearTimeout(p.timer)
        p.resolve(msg)
      }
    }
  }

  _rejectAll(reason) {
    for (const [, p] of this.pending) {
      clearTimeout(p.timer)
      p.reject(new Error(reason))
    }
    this.pending.clear()
  }

  _touch() {
    if (this.idle) clearTimeout(this.idle)
    this.idle = setTimeout(() => {
      this.idle = null
      if (this.pending.size === 0) this.stop()
    }, IDLE_MS)
    if (typeof this.idle.unref === 'function') this.idle.unref()
  }

  stop() {
    if (this.idle) clearTimeout(this.idle)
    this.idle = null
    const proc = this.proc
    this.proc = null
    this._rejectAll('maa worker stopped')
    if (!proc) return
    try {
      proc.stdin.end()
    } catch {}
    try {
      proc.kill()
    } catch {}
  }

  call(op, args = {}, timeout = 60000) {
    const run = this.queue.then(
      () => this._once(op, args, timeout),
      () => this._once(op, args, timeout),
    )
    this.queue = run.then(
      () => {},
      () => {},
    )
    return run
  }

  async _once(op, args, timeout) {
    this.ensure()
    const id = this.next++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        this.stop()
        reject(new Error(`${op} 超时（${timeout}ms），worker 已重启`))
      }, timeout)
      if (typeof timer.unref === 'function') timer.unref()
      this.pending.set(id, { timer, resolve, reject })
      try {
        this.proc.stdin.write(JSON.stringify({ id, op, ...args }) + '\n')
      } catch (e) {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(new Error(`写入 maa worker 失败：${e.message}`))
      } finally {
        this._touch()
      }
    })
  }
}

const arr = (v) => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v])

/** 把 64x36 灰度串切成 8x5 网格，比较两帧，返回变化的格子数与最强的一格 */
function diffGrid(a, b, tw = 64, th = 36) {
  const A = Buffer.from(String(a || ''), 'hex')
  const B = Buffer.from(String(b || ''), 'hex')
  if (!A.length || A.length !== B.length) return null
  const gx = 8
  const gy = 5
  let changed = 0
  let maxDelta = 0
  let maxAt = null
  for (let cy = 0; cy < gy; cy++) {
    for (let cx = 0; cx < gx; cx++) {
      let sum = 0
      let n = 0
      for (let y = Math.floor((cy * th) / gy); y < Math.floor(((cy + 1) * th) / gy); y++) {
        for (let x = Math.floor((cx * tw) / gx); x < Math.floor(((cx + 1) * tw) / gx); x++) {
          sum += Math.abs(A[y * tw + x] - B[y * tw + x])
          n++
        }
      }
      const avg = n ? sum / n : 0
      if (avg >= 6) changed++
      if (avg > maxDelta) {
        maxDelta = avg
        maxAt = [cx, cy]
      }
    }
  }
  return { changed, maxDelta: Math.round(maxDelta), maxAt }
}

/**
 * 把 skills/game-player/SKILL.md 注册成运行时技能。
 * 宿主 skills.register 在真正 get() 时还会校验 source / provider / content，缺一个就
 * 「catalog 看得到、加载必失败」，所以四个字段一起给；注册失败只记日志，不影响工具。
 */
function registerSkill(ctx, logger) {
  const dir = path.join(HERE, 'skills', 'game-player')
  const file = path.join(dir, 'SKILL.md')
  if (!existsSync(file)) {
    logger?.warn?.('[dsh-maa] skills/game-player/SKILL.md 缺失，技能未注册')
    return
  }
  let registry = null
  try {
    registry = ctx?.get ? ctx.get('skills') : null
  } catch {
    registry = null
  }
  if (!registry || (typeof registry.register !== 'function' && typeof registry.registerProvider !== 'function')) {
    logger?.warn?.('[dsh-maa] 宿主没有 skills 服务，game-player 技能未注册（工具不受影响）')
    return
  }
  let content = ''
  let description = ''
  let name = 'game-player'
  try {
    const text = readFileSync(file, 'utf8')
    const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)
    if (m) {
      for (const line of m[1].split(/\r?\n/)) {
        const kv = /^([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(line.trim())
        if (!kv) continue
        if (kv[1] === 'name') name = kv[2].trim()
        if (kv[1] === 'description') description = kv[2].trim()
      }
      content = text.slice(m[0].length).replace(/^\s*\n/, '')
    } else {
      content = text
    }
    // references/xxx.md 改写成绝对路径：模型拿到就能直接读
    content = content.replace(/references\/([\w.-]+\.md)/g, (_all, f) => path.join(dir, 'references', f))
  } catch (e) {
    logger?.warn?.(`[dsh-maa] 读 SKILL.md 失败：${e.message}`)
    return
  }
  const skill = {
    name,
    description,
    source: 'dsh-maa',
    provider: 'dsh-maa',
    content,
    resourceBase: { kind: 'directory', path: dir },
    invocation: { modelInvocable: true, userInvocable: true },
  }
  try {
    registry.register(skill)
    logger?.info?.(`[dsh-maa] 技能已注册：${name}`)
    return
  } catch (e) {
    logger?.warn?.(`[dsh-maa] skills.register 失败：${e.message}`)
  }
  try {
    registry.registerProvider(() => ({
      name: 'dsh-maa',
      async list() {
        return [{ ...skill, rank: 250, locator: { path: file }, path: file }]
      },
      async get() {
        return skill
      },
    }))
  } catch (e) {
    logger?.warn?.(`[dsh-maa] skills.registerProvider 失败：${e.message}`)
  }
}

/**
 * minitouch 通道：MAA 已经把二进制推到 /data/local/tmp/<uuid>，这里自己起一个常驻
 * `adb shell <bin> -i` 保持 stdin，直接发按下/移动/抬起。adb input 是合成触摸，拖拽会被
 * 游戏当成快速滑动；minitouch 是真触摸，而且按下与移动之间可以精确控时。
 *
 * 坐标系（本机实测校准）：触摸面板是竖屏 1080x1920，游戏画面是横屏 1920x1080，
 * 所以 横屏(X,Y) → 面板(Y, 1920 - X)。
 */
class Minitouch {
  constructor({ adb, address, shotW, shotH, devW, devH }) {
    this.adb = adb
    this.address = address
    this.shotW = shotW || 1280
    this.shotH = shotH || 720
    this.devW = devW || 1920
    this.devH = devH || 1080
    this.proc = null
    this.buf = ''
    this.maxX = 0
    this.maxY = 0
    this.ready = null
  }

  async ensure() {
    if (this.ready) return this.ready
    this.ready = this._start().catch((e) => {
      this.ready = null
      throw e
    })
    return this.ready
  }

  async _start() {
    const ls = await new Promise((resolve, reject) => {
      const p = spawn(this.adb, ['-s', this.address, 'shell', 'ls', '/data/local/tmp'], { windowsHide: true })
      let out = ''
      p.stdout.on('data', (c) => (out += c))
      p.on('exit', () => resolve(out))
      p.on('error', reject)
    })
    const bin = String(ls)
      .split(/\r?\n/)
      .map((s) => s.trim())
      .find((s) => /^[0-9a-f]{16}$/.test(s))
    if (!bin) throw new Error('设备上没有 minitouch 二进制：先用 maa_connect 让 MAA 推一次')

    const proc = spawn(this.adb, ['-s', this.address, 'shell', `/data/local/tmp/${bin}`, '-i'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    })
    this.proc = proc
    proc.stdout.setEncoding('utf8')
    proc.stderr.setEncoding('utf8')
    const onData = (c) => {
      this.buf += c
      const m = /^\^\s+(\d+)\s+(\d+)\s+(\d+)/m.exec(this.buf)
      if (m && !this.maxX) {
        this.maxX = Number(m[2])
        this.maxY = Number(m[3])
      }
    }
    proc.stdout.on('data', onData)
    proc.stderr.on('data', onData)
    proc.on('exit', () => {
      this.proc = null
      this.ready = null
    })
    const deadline = Date.now() + 20000
    while (Date.now() < deadline && (!this.maxX || !this.buf.includes('Reading from STDIN'))) {
      await new Promise((r) => setTimeout(r, 120))
    }
    if (!this.maxX) throw new Error(`minitouch 没有报出触摸面板尺寸：${this.buf.slice(0, 200)}`)
    return { maxX: this.maxX, maxY: this.maxY, bin }
  }

  /** 截图坐标 → 触摸面板坐标 */
  toPanel(x, y) {
    // 先换成设备横屏像素（1920x1080），再按 90° 逆时针映射到竖屏触摸面板（1080x1920）
    const X = (Number(x) * this.devW) / this.shotW
    const Y = (Number(y) * this.devH) / this.shotH
    const px = Math.round(Math.min(Math.max(Y, 0), this.maxX - 1))
    const py = Math.round(Math.min(Math.max(this.maxY - X, 0), this.maxY - 1))
    return { x: px, y: py }
  }

  write(seq) {
    if (!this.proc) throw new Error('minitouch 未启动')
    this.proc.stdin.write(seq)
  }

  stop() {
    try {
      this.proc?.stdin.end()
    } catch {}
    try {
      this.proc?.kill()
    } catch {}
    this.proc = null
    this.ready = null
  }
}

/** 把回调行压成可读摘要：msg\t{"what":"...","details":{...}} */
function summarize(lines) {
  const out = []
  let completed = false
  for (const raw of arr(lines)) {
    const tab = String(raw).indexOf('\t')
    const msg = tab >= 0 ? String(raw).slice(0, tab) : ''
    const body = tab >= 0 ? String(raw).slice(tab + 1) : ''
    let j = null
    try {
      j = body ? JSON.parse(body) : null
    } catch {
      continue
    }
    if (msg === '3') completed = true
    const what = j?.what ?? ''
    const d = j?.details ?? {}
    if (!what) continue
    if (['UuidGot', 'ResolutionGot', 'EmulatorFPS', 'FastestWayToScreencap', 'ResolutionInfo', 'Connected'].includes(what)) continue
    const bits = []
    if (d.taskid !== undefined) bits.push(`task=${d.taskid}`)
    if (d.name) bits.push(String(d.name))
    if (d.cur) bits.push(String(d.cur))
    if (d.algorithm) bits.push(String(d.algorithm))
    if (d.finished !== undefined) bits.push(`finished=${d.finished}`)
    if (d.cost !== undefined) bits.push(`cost=${d.cost}ms`)
    if (d.ret !== undefined) bits.push(`ret=${d.ret}`)
    if (d.why) bits.push(String(d.why))
    out.push(`${what}${bits.length ? ' ' + bits.join(' ') : ''}`)
  }
  return { lines: out, completed }
}

export function apply(ctx, config) {
  const cfg = { ...DEFAULTS, ...(config && typeof config === 'object' ? config : {}) }
  let logger = null
  try {
    const lg = ctx?.logger
    logger = typeof lg === 'function' ? lg.call(ctx, 'maa') : lg ?? null
  } catch {
    logger = null
  }

  let worker = null
  let lastConnect = null
  let lastAttach = null
  let mt = null
  let sizes = null
  let safeMode = cfg.safeMode !== false
  const guardZones = Array.isArray(cfg.guardZones) ? cfg.guardZones.filter((z) => z && z.name) : []

  /** 命中禁区就返回那条规则；坐标是截图坐标 */
  const hitZone = (x, y) => {
    const px = Number(x)
    const py = Number(y)
    if (!Number.isFinite(px) || !Number.isFinite(py)) return null
    for (const z of guardZones) {
      const x1 = Math.min(Number(z.x1), Number(z.x2))
      const x2 = Math.max(Number(z.x1), Number(z.x2))
      const y1 = Math.min(Number(z.y1), Number(z.y2))
      const y2 = Math.max(Number(z.y1), Number(z.y2))
      if (px >= x1 && px <= x2 && py >= y1 && py <= y2) return z
    }
    return null
  }

  const guardBlocked = (z, what) => ({
    ok: false,
    text: `被禁区拦住（${what}）：${z.name} —— 这个位置在保护清单里，没有执行。要临时放开先 maa_guard remove "${z.name}"。`,
    blockedBy: z.name,
  })

  /** 安全模式下把任务参数收敛到"不花稀有资源" */
  const applySafe = (type, params, allowRisky) => {
    const raw = params && typeof params === 'object' ? params : {}
    if (!safeMode || allowRisky) return { params: raw, notes: [] }
    const rule = SAFE_RULES[type]
    if (!rule) return { params: raw, notes: [] }
    try {
      return rule(raw)
    } catch (e) {
      return { params: raw, notes: [`护栏应用失败，按原参数执行：${e.message}`] }
    }
  }
  const getWorker = () => {
    if (!worker) worker = new Worker(cfg.installDir)
    return worker
  }

  const getSizes = async () => {
    if (sizes) return sizes
    const w = await ensureLoaded()
    const s = await w.call('screen', {}, 60000)
    if (!s.ok) throw new Error(`读不到分辨率：${s.error}`)
    sizes = { devW: s.deviceW, devH: s.deviceH, shotW: s.shotW, shotH: s.shotH }
    return sizes
  }

  /** minitouch 需要 adb 路径与地址；连接参数在上次 maa_connect 里 */
  const getMinitouch = async () => {
    const s = await getSizes()
    if (!mt) {
      const adb = lastConnect?.adb || cfg.adb || path.join(cfg.installDir, 'adb', 'platform-tools', 'adb.exe')
      const address = lastConnect?.address || cfg.address
      mt = new Minitouch({ adb, address, shotW: s.shotW, shotH: s.shotH, devW: s.devW, devH: s.devH })
    }
    await mt.ensure()
    return mt
  }

  /** 空闲回收会杀掉 worker，连接状态随之丢失；每次调用前确认连接，断了就用配置里的参数重连。 */
  const reconnectIfNeeded = async (w) => {
    const params = lastConnect ?? { address: cfg.address, config: cfg.connectConfig, adb: cfg.adb }
    const st = await w.call('connected', {}, 20000)
    if (st.connected) return st
    const res = await w.call('connect', params, 90000)
    if (res.ok) lastConnect = params
    return res
  }

  const precheck = () => {
    const dir = cfg.installDir
    if (!dir) return '没有配置 installDir（MAA 安装目录）'
    if (!existsSync(path.join(dir, 'MaaCore.dll'))) return `installDir 下没有 MaaCore.dll：${dir}`
    if (!existsSync(path.join(dir, 'resource', 'version.json'))) return `installDir 下没有 resource\\version.json：${dir}`
    if (!existsSync(WORKER)) return `worker 脚本不见了：${WORKER}`
    return ''
  }

  // 首次调用时自动找通道：有游戏窗口就 attach（快），否则连模拟器。
  // 只尝试一次，失败不抛错（工具自己会报"没连"），避免每次都重试拖慢。
  let autoTried = false
  const autoConnectIfIdle = async (w) => {
    if (autoTried || lastAttach || lastConnect) return
    autoTried = true
    try {
      const st = await w.call('connected', {}, 8000)
      if (st?.connected) return
    } catch {
      return
    }
    // 优先模拟器（全能力：能拖、不需要前台），连不上再退回 PC
    try {
      const addr = String(cfg.address ?? '127.0.0.1:16384')
      const res = await w.call('connect', { address: addr, config: cfg.connectConfig }, 180000)
      if (res.ok === true) {
        lastConnect = { address: addr, config: cfg.connectConfig }
        return
      }
    } catch {}
    // 退回 PC（只能看和点）
    try {
      const f = await w.call('findwindow', {}, 15000)
      const wins = arr(f?.windows)
      const hit =
        wins.find((it) => String(it.title ?? '').includes('明日方舟')) ??
        wins.find((it) => /Arknights/i.test(String(it.title ?? '')))
      if (hit) {
        const res = await w.call('attach', { hwnd: String(hit.hwnd), screencap: 16, mouse: 256, keyboard: 2 }, 60000)
        if (res.ok === true) {
          lastAttach = { hwnd: String(hit.hwnd), screencap: 16, mouse: 256, keyboard: 2 }
        }
      }
    } catch {}
  }

  const ensureLoaded = async () => {
    const bad = precheck()
    if (bad) throw new Error(bad)
    const w = getWorker()
    const res = await w.call('load', {}, 120000)
    if (!res.ok) throw new Error(`AsstLoadResource 失败（${cfg.installDir}）`)
    await reconnectIfNeeded(w)
    await autoConnectIfIdle(w)
    return w
  }

  const tools = [
    {
      name: 'maa_status',
      description:
        '查 MAA 内核状态：版本、安装目录、资源是否加载、是否已连上模拟器。第一次调用会拉起常驻 worker 并加载资源（约 2-5 秒）。',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: v.text }] },
      async execute() {
        const bad = precheck()
        if (bad) return { ok: false, text: `不可用：${bad}` }
        const w = getWorker()
        const loaded = await w.call('load', {}, 120000)
        if (!loaded.ok) return { ok: false, text: `AsstLoadResource 失败：${cfg.installDir}` }
        const st = await w.call('connected', {}, 20000)
        return {
          ok: true,
          text: `MaaCore ${loaded.version ?? '?'} · 目录 ${cfg.installDir} · 连接 ${st.connected ? '已连接' : '未连接（跑 maa_connect）'}`,
          connected: st.connected === true,
          version: loaded.version,
        }
      },
    },
    {
      name: 'maa_connect',
      description:
        '连接模拟器（默认 MuMu12 @ 127.0.0.1:16384，adb 用 MAA 目录里自带的那份）。会等 AsstConnected 变 true，最多 40 秒。',
      parameters: {
        type: 'object',
        properties: {
          address: { type: 'string', description: 'adb 地址，如 127.0.0.1:16384' },
          config: { type: 'string', description: 'MAA 连接配置名，如 MuMuEmulator12 / General' },
          adb: { type: 'string', description: 'adb.exe 路径；省略用 <installDir>\\adb\\platform-tools\\adb.exe' },
        },
        additionalProperties: false,
      },
      output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: v.text }] },
      async execute(args) {
        const w = await ensureLoaded()
        lastConnect = {
          address: args?.address ?? cfg.address,
          config: args?.config ?? cfg.connectConfig,
          adb: args?.adb ?? cfg.adb,
        }
        const res = await w.call('connect', lastConnect, 90000)
        return {
          ok: res.ok === true,
          text: res.ok
            ? `已连接 ${res.address}（config=${res.config}）`
            : `连接失败：${res.error ?? `AsstConnect 返回 ${res.connectReturned}，40 秒内未 Connected`}`,
        }
      },
    },
    {
      name: 'maa_shot',
      description:
        '截当前模拟器画面存 PNG 并返回路径（配合 read_image 看场面）。这是 MAA 内核自己的 screencap，不依赖窗口在前台。图片是 1280x720，直接把这个坐标系里的点交给 maa_tap / maa_swipe。',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string', description: '保存路径；省略则落到配置的 shotDir' } },
        additionalProperties: false,
      },
      output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: v.text }] },
      async execute(args) {
        const w = await ensureLoaded()
        const p = args?.path || path.join(cfg.shotDir, `maa-${Date.now()}.png`)
        const res = await w.call('shot', { path: p }, 60000)
        const bytes = Number(res?.bytes) || 0
        return {
          ok: res?.ok === true,
          text: res?.ok === true ? `${res.path} (${Math.round(bytes / 1024)}KB)` : `截图失败：${res?.error ?? '未知原因'}`,
          path: res?.path ? String(res.path) : '',
        }
      },
    },
    {
      name: 'maa_drag',
      description:
        '真拖拽（长按抓取 → 移动 → 松开），走 minitouch 真触摸通道。用于把干员拖到格子上、拖动列表项、调整编队。坐标同 maa_tap，是 1280x720 截图坐标。',
      parameters: {
        type: 'object',
        properties: {
          x1: { type: 'number', description: '起点 X（截图坐标）' },
          y1: { type: 'number', description: '起点 Y' },
          x2: { type: 'number', description: '终点 X' },
          y2: { type: 'number', description: '终点 Y' },
          holdMs: { type: 'number', description: '按下后停多久再开始移动（默认 220ms；游戏要"抓住"才动）' },
          ms: { type: 'number', description: '整体拖拽时长毫秒，默认 600' },
          steps: { type: 'number', description: '移动分几步，默认 12（越多越像手）' },
        },
        required: ['x1', 'y1', 'x2', 'y2'],
        additionalProperties: false,
      },
      output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: v.text }] },
      async execute(args) {
        const hit0 = hitZone(args?.x1, args?.y1) || hitZone(args?.x2, args?.y2)
        if (hit0) return guardBlocked(hit0, '拖拽')
        const m = await getMinitouch()
        const a = m.toPanel(args?.x1, args?.y1)
        const b = m.toPanel(args?.x2, args?.y2)
        const hold = Math.max(0, Math.min(3000, Number(args?.holdMs ?? 220)))
        const total = Math.max(80, Math.min(6000, Number(args?.ms ?? 600)))
        const steps = Math.max(1, Math.min(60, Number(args?.steps ?? 12)))
        const per = Math.max(0, Math.round(total / steps))
        let seq = `d 0 ${a.x} ${a.y} 50\nc\nw ${hold}\n`
        for (let i = 1; i <= steps; i++) {
          const x = Math.round(a.x + ((b.x - a.x) * i) / steps)
          const y = Math.round(a.y + ((b.y - a.y) * i) / steps)
          seq += `m 0 ${x} ${y} 50\nc\nw ${per}\n`
        }
        seq += `u 0\nw 60\nc\n`
        m.write(seq)
        return {
          ok: true,
          text: `拖拽 截图(${args?.x1},${args?.y1})→(${args?.x2},${args?.y2})，面板(${a.x},${a.y})→(${b.x},${b.y})，hold ${hold}ms + ${steps} 步，minitouch`,
        }
      },
    },
    {
      name: 'maa_longpress',
      description: '长按某个点（minitouch 真触摸）：按住 ms 毫秒再松开。用于查看干员详情、长按技能、拖拽前的抓取测试。坐标是截图坐标。',
      parameters: {
        type: 'object',
        properties: {
          x: { type: 'number', description: '截图 X' },
          y: { type: 'number', description: '截图 Y' },
          ms: { type: 'number', description: '按住多少毫秒，默认 800' },
        },
        required: ['x', 'y'],
        additionalProperties: false,
      },
      output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: v.text }] },
      async execute(args) {
        const hitLp = hitZone(args?.x, args?.y)
        if (hitLp) return guardBlocked(hitLp, '长按')
        const m = await getMinitouch()
        const p = m.toPanel(args?.x, args?.y)
        const ms = Math.max(50, Math.min(8000, Number(args?.ms ?? 800)))
        m.write(`d 0 ${p.x} ${p.y} 50\nc\nw ${ms}\nu 0\nw 60\nc\n`)
        return { ok: true, text: `长按 截图(${args?.x},${args?.y}) → 面板(${p.x},${p.y})，${ms}ms` }
      },
    },
    {
      name: 'maa_screen',
      description: '报一次设备分辨率与截图分辨率（截图 1280x720，设备 1920x1080）。maa_tap / maa_swipe 的坐标一律按**截图坐标**给，换算由插件做。',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: v.text }] },
      async execute() {
        const w = await ensureLoaded()
        const res = await w.call('screen', {}, 60000)
        return {
          ok: res.ok === true,
          text: res.ok ? `设备 ${res.deviceW}x${res.deviceH} · 截图 ${res.shotW}x${res.shotH}（缩放 ${(res.deviceW / res.shotW).toFixed(2)}x）` : `读取失败：${res.error}`,
        }
      },
    },
    {
      name: 'maa_tap',
      description:
        '在截图上点一下（坐标 = maa_shot 那张 1280x720 图里的像素）。这是给模型自己玩用的手：maa_shot 看图 → 决定点哪 → maa_tap → 再 maa_shot 确认。内部换算成设备像素后走 adb input tap。',
      parameters: {
        type: 'object',
        properties: {
          x: { type: 'number', description: '截图上的 X（0-1280）' },
          y: { type: 'number', description: '截图上的 Y（0-720）' },
          via: { type: 'string', description: '通道：adb（默认，快）或 minitouch（真触摸）' },
          verify: { type: 'boolean', description: '点击后自动校验画面是否变化，没变就偏移补点一次（默认 true）。关掉可省约 1 秒' },
          clicks: { type: 'number', description: '点击次数：1 单击（默认）/ 2 双击。卫戍协议里拿卡牌要双击' },
        },
        required: ['x', 'y'],
        additionalProperties: false,
      },
      output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: v.text }] },
      async execute(args) {
        const hit = hitZone(args?.x, args?.y)
        if (hit) return guardBlocked(hit, '点击')
        const x = Number(args?.x ?? 0)
        const y = Number(args?.y ?? 0)
        const retry = args?.verify !== false
        const w = await ensureLoaded()

        // 先拿一张缩略指纹，点完再比一次：按 8×5 网格算"变了多少格"，
        // 这样能分清"整页跳转"和"只是按钮高亮"
        let before = null
        if (retry) {
          try {
            const t1 = await w.call('thumb', {}, 30000)
            before = t1?.ok ? t1.gray : null
          } catch {
            before = null
          }
        }

        const doTap = async (dx, dy) => {
          if (String(args?.via ?? '') === 'minitouch') {
            const m = await getMinitouch()
            const p = m.toPanel(dx, dy)
            m.write(`d 0 ${p.x} ${p.y} 50\nc\nw 60\nu 0\nw 40\nc\n`)
            return { ok: true, via: 'minitouch', x: p.x, y: p.y }
          }
          return w.call('tap', { x: dx, y: dy, clicks: args?.clicks }, 30000)
        }
        const res = await doTap(x, y)
        if (res.ok !== true) return { ok: false, text: `点击失败：${res.error ?? '未知原因'}` }

        if (!retry || !before) {
          return { ok: true, text: `已点击 截图(${x},${y}) → 设备(${res.x},${res.y})${res.via === 'realmouse' ? '（真鼠标）' : ''}` }
        }

        const waitChanged = async (prev) => {
          for (let i = 0; i < 3; i++) {
            await new Promise((r) => setTimeout(r, i === 0 ? 350 : 300))
            const t = await w.call('thumb', {}, 30000)
            if (!t?.ok) continue
            const d = diffGrid(prev, t.gray)
            if (d && d.changed >= 2) return { changed: true, gray: t.gray, diff: d }
          }
          return { changed: false, gray: prev, diff: null }
        }

        let cur = await waitChanged(before)
        if (cur.changed) {
          return {
            ok: true,
            text: `已点击 截图(${x},${y}) → 设备(${res.x},${res.y})，画面变了 ${cur.diff.changed}/40 格（最强 ${cur.diff.maxDelta}）✓`,
            changed: true,
            changedCells: cur.diff.changed,
          }
        }

        // 没反应：在同一处 ±3px 补点一次（小图标差几像素是常态）
        const offsets = [
          [3, 3],
          [-4, 0],
          [0, -4],
        ]
        for (const [dx, dy] of offsets) {
          const r2 = await doTap(x + dx, y + dy)
          if (r2?.ok !== true) continue
          cur = await waitChanged(before)
          if (cur.changed) {
            return {
              ok: true,
              text: `已点击 截图(${x},${y})，第一次没反应，偏移 (${dx},${dy}) 补点后变了 ${cur.diff.changed}/40 格 ✓（这一点要偏 ${dx},${dy}）`,
              changed: true,
              usedOffset: [dx, dy],
            }
          }
        }

        return {
          ok: true,
          text: `点了 截图(${x},${y}) → 设备(${res.x},${res.y})，**40 格里几乎没变**（可能只是光标/高亮）。多半是位置不对或该元素不可点，重新截图确认后换坐标。`,
          changed: false,
        }
      },
    },
    {
      name: 'maa_swipe',
      description: '在截图上滑动（坐标同 maa_tap，都是 1280x720 截图坐标）。用于列表滚动、拖动干员、拉视角。',
      parameters: {
        type: 'object',
        properties: {
          x1: { type: 'number', description: '起点 X（截图坐标）' },
          y1: { type: 'number', description: '起点 Y' },
          x2: { type: 'number', description: '终点 X' },
          y2: { type: 'number', description: '终点 Y' },
          ms: { type: 'number', description: '滑动时长毫秒，默认 300（PC 端默认 600）' },
          holdMs: { type: 'number', description: 'PC 端：按下后保持多久再开始移动，默认 120。拖卡牌/干员这种抓取手势要 800-1200' },
          dropMs: { type: 'number', description: 'PC 端：到目标后仍按住多久再松手，默认 400。抓取类拖拽要给 500-800，松太早游戏会当成取消' },
          via: { type: 'string', description: '通道：adb（默认）或 minitouch（真触摸，慢一点但更像手）' },
        },
        required: ['x1', 'y1', 'x2', 'y2'],
        additionalProperties: false,
      },
      output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: v.text }] },
      async execute(args) {
        if (String(args?.via ?? '') === 'minitouch') {
          const m = await getMinitouch()
          const a = m.toPanel(args?.x1, args?.y1)
          const b = m.toPanel(args?.x2, args?.y2)
          const ms = Math.max(80, Math.min(6000, Number(args?.ms ?? 300)))
          const steps = Math.max(2, Math.min(40, Math.round(ms / 30)))
          const per = Math.max(0, Math.round(ms / steps))
          let seq = `d 0 ${a.x} ${a.y} 50\nc\nw 40\n`
          for (let i = 1; i <= steps; i++) {
            const x = Math.round(a.x + ((b.x - a.x) * i) / steps)
            const y = Math.round(a.y + ((b.y - a.y) * i) / steps)
            seq += `m 0 ${x} ${y} 50\nc\nw ${per}\n`
          }
          seq += `u 0\nw 40\nc\n`
          m.write(seq)
          return { ok: true, text: `已滑动（minitouch）面板(${a.x},${a.y})→(${b.x},${b.y})，${ms}ms` }
        }
        const w = await ensureLoaded()
        const res = await w.call(
          'swipe',
          { x1: Number(args?.x1 ?? 0), y1: Number(args?.y1 ?? 0), x2: Number(args?.x2 ?? 0), y2: Number(args?.y2 ?? 0), ms: args?.ms, holdMs: args?.holdMs, dropMs: args?.dropMs },
          60000,
        )
        // PC 端真鼠标拖动之后 controller 会失效，重连一次
        if (res.via === 'realmouse' && lastAttach) {
          try {
            await w.call('attach', lastAttach, 60000)
          } catch {}
        }
        return {
          ok: res.ok === true,
          text: res.ok
            ? res.via === 'realmouse'
              ? `已拖拽（真鼠标）(${args?.x1},${args?.y1}) → (${args?.x2},${args?.y2})：设备(${res.x1},${res.y1})→(${res.x2},${res.y2})，hold ${res.holdMs}ms + ${res.steps} 步 × ${res.stepMs}ms，已重连`
              : `已滑动 (${args?.x1},${args?.y1}) → (${args?.x2},${args?.y2})，${res.ms}ms`
            : `拖拽失败：${res.error}`,
        }
      },
    },
    {
      name: 'maa_key',
      description: '发一个安卓按键事件：4 = 返回，3 = 主页，187 = 任务键，82 = 菜单。返回键是最常用的"退出当前界面"。',
      parameters: {
        type: 'object',
        properties: { code: { type: 'number', description: 'keyevent 码，默认 4（返回）' } },
        additionalProperties: false,
      },
      output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: v.text }] },
      async execute(args) {
        const w = await ensureLoaded()
        const res = await w.call('key', { code: Number(args?.code ?? 4) }, 30000)
        return { ok: res.ok === true, text: res.ok ? `已发送 keyevent ${res.code}` : `按键失败：${res.error}` }
      },
    },
    {
      name: 'maa_task',
      description:
        '给 MAA 追加一个任务并启动。type 是 MAA 的任务名（StartUp / Fight / Recruit / Infrast / Mall / Award / LinkStart / Copilot），params 是它要的 JSON 对象。run=false 只追加不启动。会边跑边收日志，等到全部完成或超时。注意：这会真的操作你的游戏账号。',
      parameters: {
        type: 'object',
        properties: {
          type: { type: 'string', description: '任务类型，如 StartUp、Fight、LinkStart' },
          params: { type: 'object', description: '任务参数，如 {"stage":"CE-6","times":1}' },
          run: { type: 'boolean', description: '是否立刻 AsstStart（默认 true）' },
          waitSec: { type: 'number', description: '最多等多少秒，默认 120' },
          allowRisky: { type: 'boolean', description: '关掉本次的安全护栏（会用源石/药剂/加急/信用购买）。默认 false' },
        },
        required: ['type'],
        additionalProperties: false,
      },
      output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: v.text }] },
      async execute(args) {
        const w = await ensureLoaded()
        const type = String(args?.type ?? '')
        if (!TASK_TYPES.includes(type)) {
          return { ok: false, text: `未知任务类型 ${type}。可用：${TASK_TYPES.join(' / ')}` }
        }
        const guarded = applySafe(type, args?.params, args?.allowRisky === true)
        const params = JSON.stringify(guarded.params ?? {})
        const guardNote = guarded.notes.length ? `\n护栏：${guarded.notes.join('；')}` : ''
        const appended = await w.call('append', { type, params }, 30000)
        if (!appended.ok) return { ok: false, text: `追加任务失败：${appended.error ?? 'AsstAppendTask 返回负值'}` }
        const run = args?.run !== false
        if (!run) return { ok: true, text: `已追加 ${type}（taskId=${appended.taskId}），未启动${guardNote}` }

        await w.call('drain', {}, 20000) // 丢掉启动前的旧日志
        const started = await w.call('start', {}, 30000)
        if (!started.ok) return { ok: false, text: `AsstStart 失败（taskId=${appended.taskId}）` }

        const waitMs = Math.max(5, Math.min(1800, Number(args?.waitSec ?? 120))) * 1000
        const deadline = Date.now() + waitMs
        const seen = []
        let completed = false
        while (Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 1500))
          const d = await w.call('drain', {}, 20000)
          const s = summarize(d.lines)
          seen.push(...s.lines)
          if (s.completed) {
            completed = true
            break
          }
          const runState = await w.call('running', {}, 20000)
          if (runState.running === false && seen.length) break
        }
        const tail = seen.slice(-25)
        return {
          ok: true,
          text: `${completed ? '任务全部完成' : '已启动，等待窗口结束（可能还在跑）'} · ${type}${appended.taskId !== undefined ? ` taskId=${appended.taskId}` : ''}${guardNote}\n${tail.length ? tail.join('\n') : '（没有可读回调）'}`,
          completed,
        }
      },
    },
    {
      name: 'maa_deploy',
      description:
        '按方舟真实手势放干员：按住干员卡 → 拖到格子 → **不停手，继续往 direction 方向拖一段定朝向** → 松手。这就是 MAA Copilot 作业里 Deploy{location,direction} 的手动等价物；只拖到格子不定方向，等于没选朝向。坐标全是截图坐标。',
      parameters: {
        type: 'object',
        properties: {
          cardX: { type: 'number', description: '干员卡中心 X（底部干员条上）' },
          cardY: { type: 'number', description: '干员卡中心 Y，通常 690' },
          cellX: { type: 'number', description: '目标格子中心 X' },
          cellY: { type: 'number', description: '目标格子中心 Y' },
          direction: { type: 'string', enum: ['up', 'down', 'left', 'right'], description: '部署朝向，默认 right' },
          dirDistance: { type: 'number', description: '定朝向时继续拖多远（截图像素），默认 70' },
          holdMs: { type: 'number', description: '按住多久再开始移动，默认 260' },
          moveMs: { type: 'number', description: '移动到格子的耗时，默认 650' },
        },
        required: ['cardX', 'cardY', 'cellX', 'cellY'],
        additionalProperties: false,
      },
      output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: v.text }] },
      async execute(args) {
        const hit = hitZone(args?.cardX, args?.cardY) || hitZone(args?.cellX, args?.cellY)
        if (hit) return guardBlocked(hit, '部署')
        const m = await getMinitouch()
        const a = m.toPanel(args?.cardX, args?.cardY)
        const b = m.toPanel(args?.cellX, args?.cellY)
        const dir = String(args?.direction ?? 'right')
        const dist = Math.max(20, Math.min(200, Number(args?.dirDistance ?? 70)))
        const dv = {
          up: { dx: -(args?.cardX - args?.cellX) * 0, dy: -dist },
          down: { dx: 0, dy: dist },
          left: { dx: -dist, dy: 0 },
          right: { dx: dist, dy: 0 },
        }[dir] ?? { dx: dist, dy: 0 }
        const endPx = m.toPanel(Number(args?.cellX) + dv.dx, Number(args?.cellY) + dv.dy)

        const hold = Math.max(60, Math.min(2000, Number(args?.holdMs ?? 260)))
        const total = Math.max(120, Math.min(5000, Number(args?.moveMs ?? 650)))
        const steps = 12
        const per = Math.max(0, Math.round(total / steps))
        let seq = `d 0 ${a.x} ${a.y} 50\nc\nw ${hold}\n`
        for (let i = 1; i <= steps; i++) {
          const x = Math.round(a.x + ((b.x - a.x) * i) / steps)
          const y = Math.round(a.y + ((b.y - a.y) * i) / steps)
          seq += `m 0 ${x} ${y} 50\nc\nw ${per}\n`
        }
        // 定朝向：仍按着，继续往目标方向挪一小段
        seq += `m 0 ${endPx.x} ${endPx.y} 50\nc\nw 180\n`
        seq += `u 0\nw 60\nc\n`
        m.write(seq)
        return {
          ok: true,
          text: `部署：卡(${args?.cardX},${args?.cardY}) → 格(${args?.cellX},${args?.cellY}) 朝向 ${dir}（续拖 ${dist}px），面板 ${a.x},${a.y} → ${b.x},${b.y} → ${endPx.x},${endPx.y}。吹完截图看 COST 和站位。`,
        }
      },
    },
    {
      name: 'maa_attach',
      description:
        'PC 端（鹰角启动器 / 官方客户端）：不走 adb，直接把 MaaCore 绑到游戏窗口。给 hwnd，或用 title 按窗口标题匹配（如 "明日方舟"）。默认 PrintWindow 截图 + PostMessage 后台输入，窗口被挡也能用。绑成功后 maa_shot / maa_task 都走这条通道。',
      parameters: {
        type: 'object',
        properties: {
          hwnd: { type: 'string', description: '游戏窗口句柄（dt_windows 给的）' },
          title: { type: 'string', description: '窗口标题子串，没给 hwnd 时用它找窗口' },
          screencap: { type: 'number', description: '截图方式：1 GDI / 2 FramePool / 4 DXGI桌面复制 / 8 DXGI窗口 / 16 PrintWindow（默认）/ 32 ScreenDC' },
          mouse: { type: 'number', description: '鼠标输入：1 Seize / 2 SendMessage / 4 PostMessage（默认）/ 8 LegacyEvent / 32+ 带光标位置变体' },
          keyboard: { type: 'number', description: '键盘输入，同 mouse，默认 4' },
        },
        additionalProperties: false,
      },
      output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: v.text }] },
      async execute(args) {
        const w = getWorker()
        const loaded = await w.call('load', {}, 120000)
        if (!loaded.ok) return { ok: false, text: `AsstLoadResource 失败：${cfg.installDir}` }
        const res = await w.call(
          'attach',
          { hwnd: args?.hwnd, title: args?.title, screencap: args?.screencap, mouse: args?.mouse, keyboard: args?.keyboard },
          60000,
        )
        if (res.ok !== true) {
          const why =
            res.attachReturned === true
              ? 'AttachWindow 返回成功但 Connected 仍为 false：窗口可能已关闭、已最小化，或不在当前会话'
              : 'AsstAttachWindow 返回失败：窗口句柄无效、已关闭，或权限不足（PC 端需要管理员）'
          return { ok: false, text: `绑定失败：${why}（hwnd=${res.hwnd ?? args?.hwnd ?? '?'}）` }
        }
        lastAttach = { hwnd: String(args?.hwnd ?? res.hwnd), screencap: args?.screencap, mouse: args?.mouse, keyboard: args?.keyboard }
        return {
          ok: true,
          text: `已绑定 PC 端窗口 hwnd=${res.hwnd}（截图 ${res.screencap} / 鼠标 ${res.mouse} / 键盘 ${res.keyboard}）。接下来 maa_shot 截画面、maa_task 跑任务链都走这条通道。`,
        }
      },
    },
    {
      name: 'maa_switch',
      description:
        '一键切换连接通道。mode="emulator" 连 MuMu 的 adb（**全能力**：看/点/拖，且不需要前台，最小化也能操作）；mode="pc" 自动找「明日方舟」窗口并 attach（截图快 4 倍 62ms，但**只能看和点，拖拽架构上做不到**）；mode="auto" 默认**优先模拟器**（能力全），模拟器不可用才退回 PC。prefer="pc" 可改回 PC 优先。',
      parameters: {
        type: 'object',
        properties: {
          mode: { type: 'string', description: 'emulator | pc | auto（默认 auto=优先模拟器）' },
          prefer: { type: 'string', description: 'auto 模式下的偏好：emulator（默认）或 pc' },
          title: { type: 'string', description: 'PC 端窗口标题子串，默认「明日方舟」' },
          address: { type: 'string', description: '模拟器 adb 地址，默认 127.0.0.1:16384' },
          screencap: { type: 'number', description: 'PC 端截图方式，默认 16 PrintWindow' },
          mouse: { type: 'number', description: 'PC 端鼠标输入，默认 256 PostMessageWithWindowPos' },
          keyboard: { type: 'number', description: 'PC 端键盘输入，默认 2 SendMessage' },
        },
        additionalProperties: false,
      },
      output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: v.text }] },
      async execute(args) {
        const w = await ensureLoaded()
        const mode0 = String(args?.mode ?? 'auto')
        const loaded = await w.call('load', {}, 120000)
        if (!loaded.ok) return { ok: false, text: `AsstLoadResource 失败：${cfg.installDir}` }

        const tryPc = async () => {
          const f = await w.call('findwindow', {}, 20000)
          if (f.ok !== true) return { ok: false, why: `枚举窗口失败：${f.error}` }
          const want = String(args?.title ?? '明日方舟')
          const wins = arr(f.windows)
          const hit = wins.find((it) => String(it.title ?? '').includes(want)) ?? wins.find((it) => /Arknights/i.test(String(it.title ?? '')))
          if (!hit) {
            const titles = wins.map((it) => String(it.title)).filter(Boolean).slice(0, 8)
            return { ok: false, why: `没找到标题含「${want}」的窗口（现有：${titles.join(' / ')}）` }
          }
          const res = await w.call(
            'attach',
            { hwnd: String(hit.hwnd), screencap: args?.screencap, mouse: args?.mouse, keyboard: args?.keyboard },
            60000,
          )
          if (res.ok !== true) return { ok: false, why: `attach 失败（hwnd=${hit.hwnd}，${res.attachReturned ? '已返回成功但未连上' : '返回失败'}）` }
          lastAttach = { hwnd: String(hit.hwnd), screencap: args?.screencap, mouse: args?.mouse, keyboard: args?.keyboard }
          lastConnect = null
          return { ok: true, text: `已切到 PC 端：${hit.title} (hwnd=${hit.hwnd}, pid=${hit.pid})\n可看可点，拖拽不可用` }
        }

        const tryEmu = async () => {
          const addr = String(args?.address ?? cfg.address ?? '127.0.0.1:16384')
          try {
            const res = await w.call('connect', { address: addr, config: cfg.connectConfig }, 180000)
            if (res.ok !== true) return { ok: false, why: `连接失败：${res.error ?? 'connect 返回 false'}（模拟器可能没开，或 adb 端口不对）` }
            lastConnect = { address: addr, config: cfg.connectConfig }
            lastAttach = null
            return { ok: true, text: `已切到模拟器：${addr}（${cfg.connectConfig}）\n可看可点可拖` }
          } catch (e) {
            return { ok: false, why: `连接异常：${e?.message ?? e}` }
          }
        }

        if (mode0 === 'pc') {
          const r = await tryPc()
          return { ok: r.ok, text: r.ok ? r.text : `切换失败：${r.why}` }
        }
        if (mode0 === 'emulator') {
          const r = await tryEmu()
          return { ok: r.ok, text: r.ok ? r.text : `切换失败：${r.why}` }
        }
        // auto: 默认优先模拟器（全能力：能拖、不需要前台），模拟器不可用才退回 PC
        const prefer = String(args?.prefer ?? 'emulator')
        if (prefer === 'pc') {
          const a = await tryPc()
          if (a.ok) return { ok: true, text: a.text }
          const b = await tryEmu()
          if (b.ok) return { ok: true, text: `PC 端不可用（${a.why}），已退回模拟器\n${b.text}` }
          return { ok: false, text: `两条通道都不可用：\n- PC：${a.why}\n- 模拟器：${b.why}` }
        }
        const b = await tryEmu()
        if (b.ok) return { ok: true, text: b.text }
        const a = await tryPc()
        if (a.ok) return { ok: true, text: `模拟器不可用（${b.why}），已退回 PC 端——注意 PC 端只能看和点，拖拽用不了\n${a.text}` }
        return { ok: false, text: `两条通道都不可用：\n- 模拟器：${b.why}\n- PC：${a.why}` }
      },
    },
    {
      name: 'maa_doctor',
      description:
        '一次跑完所有自检：内核 DLL、资源目录、tasks.json、连接方式、Connected、窗口是否还活着、PC 端有没有前台焦点、分辨率换算比例、能不能截图（耗时）、模板库与 manifest 是否齐全。每项都带修复提示。新会话接手、或出现"点了没反应"时先跑它。',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: v.text }] },
      async execute() {
        const w = await ensureLoaded()
        const res = await w.call('doctor', {}, 120000)
        if (res.ok !== true) return { ok: false, text: `自检失败：${res.error}` }
        const lines = [`模式 ${res.mode} · ${res.failed} 项需要注意`]
        if (res.mode === 'pc') {
          lines.push('⚠️ 当前是 PC 端：能看（62ms）能点，**拖拽架构上做不到**。要拖拽请 maa_switch {mode:"emulator"}')
        } else if (res.mode === 'adb' || res.mode === 'emulator') {
          lines.push('✅ 当前是模拟器：看（266ms）/点/拖都能用，且**不需要窗口前台**（最小化也能操作）')
        }
        for (const c of arr(res.checks)) {
          const mark = c.ok ? '✅' : '⚠️'
          lines.push(`${mark} ${c.id}: ${c.detail}`)
          if (!c.ok && c.hint) lines.push(`     → ${c.hint}`)
        }
        if (res.failed === 0) lines.push('全部通过，可以直接 maa_shot 认屏。')
        return { ok: true, text: lines.join('\n'), failed: res.failed }
      },
    },
    {
      name: 'maa_templates',
      description:
        '列出已学的模板（名字、大小、学习时间）并读出 manifest.json 里"这个名字是哪个图标、干什么用的"。新会话接手时先跑它，就知道有哪些现成图标可用，不用重新截图问我。',
      parameters: {
        type: 'object',
        properties: { dir: { type: 'string', description: '模板目录（可选，默认 D:\\dddddds\\maa-templates）' } },
        additionalProperties: false,
      },
      output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: v.text }] },
      async execute(args) {
        const w = await ensureLoaded()
        const res = await w.call('list', { dir: args?.dir }, 30000)
        if (res.ok !== true) return { ok: false, text: `读取失败：${res.error}` }
        const names = arr(res.templates).map((t) => String(t.name))
        let manifest = null
        try {
          manifest = res.manifest ? JSON.parse(res.manifest) : null
        } catch {
          manifest = null
        }
        const lines = [`模板目录 ${res.dir} · ${res.count} 个`]
        if (manifest?.templates) {
          lines.push(`主题：${manifest.theme ?? '?'}（${manifest.note ?? ''}）`)
          for (const [name, meta] of Object.entries(manifest.templates)) {
            const have = names.includes(name) ? '' : '  ⚠ 文件缺失'
            lines.push(`- ${name} = ${meta.label ?? '?'} · 中心 ${JSON.stringify(meta.center ?? [])} · 分数 ${meta.score ?? '?'} · ${meta.use ?? ''}${have}`)
          }
          const extra = names.filter((n) => !manifest.templates[n])
          if (extra.length) lines.push(`未登记：${extra.join(', ')}`)
        } else {
          lines.push('（没有 manifest.json：只有文件名，含义未知）')
          for (const t of arr(res.templates)) lines.push(`- ${t.name} (${Math.round((t.bytes || 0) / 1024)}KB, ${t.modified})`)
        }
        return { ok: true, text: lines.join('\n'), count: res.count }
      },
    },
    {
      name: 'maa_learn',
      description:
        '把一个界面元素的当前画面存成模板（灰度 PNG），之后用 maa_match 本地找它，不再靠眼睛估坐标。坐标是截图坐标；换个主题/换分辨率要重新学。模板默认存 D:\\dddddds\\maa-templates。',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: '模板名（英文短名，如 home_terminal）' },
          x: { type: 'number', description: '元素左上 X（截图坐标）' },
          y: { type: 'number', description: '元素左上 Y' },
          w: { type: 'number', description: '宽' },
          h: { type: 'number', description: '高' },
          dir: { type: 'string', description: '模板目录（可选）' },
        },
        required: ['name', 'x', 'y', 'w', 'h'],
        additionalProperties: false,
      },
      output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: v.text }] },
      async execute(args) {
        const w = await ensureLoaded()
        const res = await w.call(
          'learn',
          { name: String(args?.name ?? ''), x: args?.x, y: args?.y, w: args?.w, h: args?.h, dir: args?.dir },
          60000,
        )
        return {
          ok: res.ok === true,
          text: res.ok ? `已学模板 ${res.name}：${res.w}x${res.h} @(${res.from}) → ${res.path}` : `学习失败：${res.error}`,
        }
      },
    },
    {
      name: 'maa_match',
      description:
        '在当前画面里找已学的模板（归一化互相关，纯本地，0 token）。给 roi 只在那一块找（更快更准）；不给我就全屏找。返回 score 与中心点，可直接喂给 maa_tap。',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: '模板名（maa_learn 存的）' },
          rx: { type: 'number', description: '搜索区左上 X（可选）' },
          ry: { type: 'number', description: '搜索区左上 Y（可选）' },
          rw: { type: 'number', description: '搜索区宽（可选）' },
          rh: { type: 'number', description: '搜索区高（可选）' },
          path: { type: 'string', description: '直接给模板 png 路径（可选，优先于 name）' },
        },
        required: ['name'],
        additionalProperties: false,
      },
      output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: v.text }] },
      async execute(args) {
        const w = await ensureLoaded()
        const t0 = Date.now()
        const res = await w.call(
          'match',
          { name: String(args?.name ?? ''), rx: args?.rx, ry: args?.ry, rw: args?.rw, rh: args?.rh, path: args?.path },
          120000,
        )
        if (res.ok !== true) return { ok: false, text: `匹配失败：${res.error}` }
        const ms = Date.now() - t0
        const verdict = res.score >= 0.9 ? '在' : res.score >= 0.75 ? '可能在（分数偏低）' : '多半不在'
        return {
          ok: true,
          text: `模板 ${res.name}：score ${res.score} → ${verdict}，位置 (${res.x},${res.y}) ${res.w}x${res.h}，中心 (${res.cx},${res.cy})，${ms}ms`,
          score: res.score,
          cx: res.cx,
          cy: res.cy,
        }
      },
    },
    {
      name: 'maa_do',
      description:
        '批处理：一次调用按顺序执行多步（tap / dblclick / swipe / wait / key / shot），**中间不截图**，只在最后可选截一张并给出首尾差异格数。专治"每动一下截一次图"烧 token 又慢的问题。steps 里每个元素形如 {op:"tap",x,y} / {op:"dblclick",x,y} / {op:"swipe",x1,y1,x2,y2,ms,holdMs} / {op:"wait",ms} / {op:"key",code}。',
      parameters: {
        type: 'object',
        properties: {
          steps: {
            type: 'array',
            description: '动作序列',
            items: {
              type: 'object',
              properties: {
                op: { type: 'string', description: 'tap | dblclick | swipe | wait | key | shot' },
                x: { type: 'number' },
                y: { type: 'number' },
                x1: { type: 'number' },
                y1: { type: 'number' },
                x2: { type: 'number' },
                y2: { type: 'number' },
                ms: { type: 'number' },
                holdMs: { type: 'number' },
                code: { type: 'number' },
                path: { type: 'string' },
              },
              required: ['op'],
              additionalProperties: false,
            },
          },
          shot: { type: 'string', description: '最后截一张存到这里（可选）' },
          verify: { type: 'boolean', description: '是否比较首尾画面（默认 true，只报变化格数，不返回图）' },
        },
        required: ['steps'],
        additionalProperties: false,
      },
      output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: v.text }] },
      async execute(args) {
        const w = await ensureLoaded()
        const steps = arr(args?.steps)
        const doVerify = args?.verify !== false
        let first = null
        if (doVerify) {
          try {
            const t = await w.call('thumb', {}, 30000)
            first = t?.ok ? t.gray : null
          } catch {
            first = null
          }
        }
        const log = []
        for (const st of steps) {
          const op = String(st?.op ?? '')
          try {
            if (op === 'wait') {
              await new Promise((r) => setTimeout(r, Number(st?.ms ?? 300)))
              log.push(`wait ${st?.ms ?? 300}ms`)
            } else if (op === 'tap' || op === 'dblclick') {
              const r = await w.call('tap', { x: st?.x, y: st?.y, clicks: op === 'dblclick' ? 2 : 1 }, 30000)
              if (r?.ok !== true) throw new Error(r?.error ?? 'tap failed')
              log.push(`${op}(${st?.x},${st?.y})`)
            } else if (op === 'swipe') {
              const r = await w.call(
                'swipe',
                { x1: st?.x1, y1: st?.y1, x2: st?.x2, y2: st?.y2, ms: st?.ms, holdMs: st?.holdMs },
                60000,
              )
              if (r?.ok !== true) throw new Error(r?.error ?? 'swipe failed')
              log.push(`swipe(${st?.x1},${st?.y1}->${st?.x2},${st?.y2})`)
              // PC 端拖拽会废掉 controller，重连一次
              if (r.via === 'realmouse' && lastAttach) {
                try {
                  await w.call('attach', lastAttach, 60000)
                } catch {}
              }
            } else if (op === 'key') {
              const r = await w.call('key', { code: Number(st?.code ?? 4) }, 20000)
              if (r?.ok !== true) throw new Error(r?.error ?? 'key failed')
              log.push(`key(${st?.code})`)
            } else if (op === 'shot') {
              const r = await w.call('shot', { path: st?.path }, 30000)
              log.push(`shot(${r?.path ?? '?'})`)
            } else {
              throw new Error(`unknown op ${op}`)
            }
          } catch (e) {
            return { ok: false, text: `第 ${log.length + 1} 步失败（${op}）：${e?.message ?? e}\n已完成：${log.join(' → ')}` }
          }
        }
        let tail = ''
        if (doVerify && first) {
          try {
            const t = await w.call('thumb', {}, 30000)
            const d = t?.ok ? diffGrid(first, t.gray) : null
            if (d) tail = `，首尾差 ${d.changed}/40 格`
          } catch {}
        }
        let shotPath = ''
        if (args?.shot) {
          try {
            const r = await w.call('shot', { path: args.shot }, 30000)
            shotPath = `\n截图：${r?.path ?? args.shot}`
          } catch {}
        }
        return { ok: true, text: `${steps.length} 步完成${tail}\n${log.join(' → ')}${shotPath}` }
      },
    },
    {
      name: 'maa_buy',
      description:
        '卫戍协议「买+部署」四步连招（一次调用跑完，中间不截图）：双击手牌卡 → 点确认购买 → 从角色脚拖进格子（等吸附）→ 再拖一小段定朝向。注意：①只能用 adb swipe（minitouch 拖不动角色）②角色买完会站进角色栏，脚的位置要你自己先 maa_shot 看一眼传 charX/charY ③成功判据是「剩余可放置角色」数字 −1。',
      parameters: {
        type: 'object',
        properties: {
          cardX: { type: 'number', description: '手牌卡中心 X' },
          cardY: { type: 'number', description: '手牌卡中心 Y（通常 635）' },
          charX: { type: 'number', description: '买完后角色【脚】的 X（先截图看）' },
          charY: { type: 'number', description: '买完后角色【脚】的 Y（约 470）' },
          cellX: { type: 'number', description: '目标格子中心 X' },
          cellY: { type: 'number', description: '目标格子中心 Y' },
          confirmX: { type: 'number', description: '「确认购买」按钮 X；默认跟着卡片走（= cardX），不要传固定值' },
          confirmY: { type: 'number', description: '「确认购买」按钮 Y，默认 600' },
          faceDx: { type: 'number', description: '定朝向时从角色位置往右拖多少像素，默认 85（负数是往左）' },
          holdMs: { type: 'number', description: '拖进格子时按下保持毫秒，默认 300' },
          ms: { type: 'number', description: '拖进格子总时长，默认 1200' },
          shot: { type: 'string', description: '完成后截图路径（可选，强烈建议给，用来看是否真的部署了）' },
        },
        required: ['cardX', 'cardY', 'charX', 'charY', 'cellX', 'cellY'],
        additionalProperties: false,
      },
      output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: v.text }] },
      async execute(args) {
        const w = await ensureLoaded()
        const cardX = Number(args?.cardX ?? 0)
        const cardY = Number(args?.cardY ?? 635)
        const charX = Number(args?.charX ?? 0)
        const charY = Number(args?.charY ?? 470)
        const cellX = Number(args?.cellX ?? 0)
        const cellY = Number(args?.cellY ?? 0)
        const log = []

        // ① 双击买卡 → 弹详情 + 确认购买
        const r1 = await w.call('tap', { x: cardX, y: cardY, clicks: 2 }, 30000)
        if (r1?.ok !== true) return { ok: false, text: `双击买卡失败：${r1?.error}` }
        log.push(`双击(${cardX},${cardY})`)
        await new Promise((r) => setTimeout(r, 700))

        // ② 确认购买（按钮位置跟着卡片走，固定在卡片上方约 35px）
        const cx = Number(args?.confirmX ?? cardX + 5)
        const cy = Number(args?.confirmY ?? 600)
        const r2 = await w.call('tap', { x: cx, y: cy, clicks: 1 }, 30000)
        if (r2?.ok !== true) return { ok: false, text: `确认购买失败：${r2?.error}\n已完成：${log.join(' → ')}` }
        log.push(`确认购买(${cx},${cy})`)
        await new Promise((r) => setTimeout(r, 900))

        // ③ 从脚拖进格子（等吸附）
        const r3 = await w.call(
          'swipe',
          { x1: charX, y1: charY, x2: cellX, y2: cellY, ms: Number(args?.ms ?? 1200), holdMs: Number(args?.holdMs ?? 300) },
          60000,
        )
        if (r3?.ok !== true) return { ok: false, text: `拖进格子失败：${r3?.error}\n已完成：${log.join(' → ')}` }
        log.push(`拖(${charX},${charY})→(${cellX},${cellY})`)
        await new Promise((r) => setTimeout(r, 700))

        // ④ 再拖一小段定朝向（不做这步角色不算部署）
        const dx = Number(args?.faceDx ?? 85)
        const r4 = await w.call(
          'swipe',
          { x1: cellX, y1: cellY, x2: cellX + dx, y2: cellY, ms: 400, holdMs: 200 },
          60000,
        )
        if (r4?.ok !== true) return { ok: false, text: `定朝向失败：${r4?.error}\n已完成：${log.join(' → ')}` }
        log.push(`定朝向(${cellX},${cellY})→(${cellX + dx},${cellY})`)

        let shotPath = ''
        if (args?.shot) {
          try {
            await new Promise((r) => setTimeout(r, 400))
            const r = await w.call('shot', { path: args.shot }, 30000)
            shotPath = `\n截图：${r?.path ?? args.shot}（看「剩余可放置角色」是否 −1 才算成功）`
          } catch {}
        }
        return {
          ok: true,
          text: `四步完成：${log.join(' → ')}${shotPath}`,
        }
      },
    },
    {
      name: 'maa_enter_sovereign',
      description:
        '一键进卫戍协议：假定当前在主界面（英文大字主题），自动走 终端 → 卫戍协议 → 独立模拟 → 开始模拟 → 三屏开局 → 进局，全程中间不截图，最后截一张。省掉十几轮的看图-点-看图。',
      parameters: {
        type: 'object',
        properties: {
          shot: { type: 'string', description: '最后截图路径（可选）' },
          from: { type: 'string', description: '起点：home=主界面（默认，走终端→卫戍协议→…）；sovereign=已经在卫戍协议主页（直接选独立模拟）；difficulty=已经在难度页（直接开始模拟）' },
          confirmStrategy: { type: 'boolean', description: '2/3 选择策略页是否直接确认默认选中的那张（默认 true）' },
        },
        additionalProperties: false,
      },
      output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: v.text }] },
      async execute(args) {
        const w = await ensureLoaded()
        const from = String(args?.from ?? 'home')
        const head =
          from === 'difficulty'
            ? []
            : from === 'sovereign'
              ? [{ x: 1148, y: 660, d: 1400, label: '独立模拟' }]
              : [
                  { x: 955, y: 230, d: 1400, label: '终端' },
                  { x: 1100, y: 205, d: 1600, label: '卫戍协议' },
                  { x: 1148, y: 660, d: 1400, label: '独立模拟' },
                ]
        const steps = [
          ...head,
          { x: 1150, y: 672, d: 3500, label: '开始模拟' },
          { x: 1150, y: 668, d: 3000, label: '1/3 准备就绪' },
          { x: 1148, y: 605, d: 2500, label: '2/3 确认选择', clicks: 2 },
          { x: 1150, y: 668, d: 6000, label: '3/3 准备就绪' },
        ]
        const log = []
        for (const s of steps) {
          const r = await w.call('tap', { x: s.x, y: s.y, clicks: s.clicks ?? 1 }, 30000)
          if (r?.ok !== true) return { ok: false, text: `在「${s.label}」失败：${r?.error}\n已完成：${log.join(' → ')}` }
          log.push(s.label)
          await new Promise((r2) => setTimeout(r2, s.d))
        }
        let shotPath = ''
        try {
          const p = args?.shot ?? `D:/dddddds/maa-shots/sovereign-enter-${Date.now()}.png`
          const r = await w.call('shot', { path: p }, 30000)
          shotPath = r?.path ?? p
        } catch {}
        return {
          ok: true,
          text: `已进局（7 步一次完成）\n${log.join(' → ')}\n截图：${shotPath}`,
        }
      },
    },
    {
      name: 'maa_pause',
      description:
        '战斗中暂停 / 继续。方舟没有键盘暂停键，只能点屏幕右上的「‖」；暂停后画面停住，这时拖干员不结算，恢复的瞬间才落地（"划火柴"/0 帧部署的基础）。',
      parameters: {
        type: 'object',
        properties: {
          x: { type: 'number', description: '暂停按钮 X，默认 1210' },
          y: { type: 'number', description: '暂停按钮 Y，默认 45' },
          waitMs: { type: 'number', description: '点完等多久，默认 500（暂停有动画）' },
        },
        additionalProperties: false,
      },
      output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: v.text }] },
      async execute(args) {
        const x = Number(args?.x ?? 1210)
        const y = Number(args?.y ?? 45)
        const hit = hitZone(x, y)
        if (hit) return guardBlocked(hit, '暂停')
        const w = await ensureLoaded()
        const res = await w.call('tap', { x, y }, 30000)
        await new Promise((r) => setTimeout(r, Math.max(0, Number(args?.waitMs ?? 500))))
        return {
          ok: res.ok === true,
          text: res.ok ? `已点暂停/继续 (${x},${y})，等了 ${args?.waitMs ?? 500}ms。截一张确认画面是不是停住。` : `失败：${res.error}`,
        }
      },
    },
    {
      name: 'maa_step',
      description:
        '专治"模型延迟高"：把「解冻 → 拖一个干员 → 立刻再暂停」压成一次调用，游戏只在你拖拽的这 0.6-1 秒里真正跑，其余时间都冻在暂停态。前提是当前已经在暂停（进战斗先 maa_pause 一次，或传 startPaused:false 让它自己先暂停）。调用结束后仍处于暂停态，可以继续想下一步。',
      parameters: {
        type: 'object',
        properties: {
          pickX: { type: 'number', description: '干员卡中心 X（截图坐标）' },
          pickY: { type: 'number', description: '干员卡中心 Y，通常 690' },
          dropX: { type: 'number', description: '目标格子中心 X' },
          dropY: { type: 'number', description: '目标格子中心 Y' },
          pauseX: { type: 'number', description: '暂停/继续按钮 X，默认 1205' },
          pauseY: { type: 'number', description: '暂停/继续按钮 Y，默认 45' },
          holdMs: { type: 'number', description: '按住多久再移动，默认 200（越小暴露时间越短）' },
          moveMs: { type: 'number', description: '移动耗时，默认 420' },
          startPaused: { type: 'boolean', description: '当前是否已暂停，默认 true；false 时它先暂停一次' },
          stayPaused: { type: 'boolean', description: '结束后是否再暂停，默认 true' },
          resumeDelayMs: { type: 'number', description: '解冻后等多少毫秒再拖，默认 320。太小的话暂停遮罩还没消失，手势会被吃掉（实测 50ms 时人放不上去）' },
        },
        required: ['pickX', 'pickY', 'dropX', 'dropY'],
        additionalProperties: false,
      },
      output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: v.text }] },
      async execute(args) {
        const w = await ensureLoaded()
        const px = Number(args?.pauseX ?? 1205)
        const py = Number(args?.pauseY ?? 45)
        const hit = hitZone(args?.pickX, args?.pickY) || hitZone(args?.dropX, args?.dropY)
        if (hit) return guardBlocked(hit, 'maa_step')
        const startPaused = args?.startPaused !== false
        const stayPaused = args?.stayPaused !== false
        const m = await getMinitouch()

        if (!startPaused) {
          const p0 = await w.call('tap', { x: px, y: py }, 30000)
          if (p0.ok !== true) return { ok: false, text: `先暂停失败：${p0.error}` }
          await new Promise((r) => setTimeout(r, 450))
        }

        // 解冻 + 拖拽，暴露时间越短越好
        const p1 = await w.call('tap', { x: px, y: py }, 30000)
        if (p1.ok !== true) return { ok: false, text: `解冻失败：${p1.error}` }
        // 暂停遮罩消失要几帧；这个窗口内发手势会被丢掉（实测 50ms 时人放不上去）
        await new Promise((r) => setTimeout(r, Math.max(60, Math.min(1500, Number(args?.resumeDelayMs ?? 320)))))

        const a = m.toPanel(args?.pickX, args?.pickY)
        const b = m.toPanel(args?.dropX, args?.dropY)
        const hold = Math.max(40, Math.min(1200, Number(args?.holdMs ?? 200)))
        const total = Math.max(80, Math.min(2000, Number(args?.moveMs ?? 420)))
        const steps = 10
        const per = Math.max(0, Math.round(total / steps))
        let seq = `d 0 ${a.x} ${a.y} 50\nc\nw ${hold}\n`
        for (let i = 1; i <= steps; i++) {
          const x = Math.round(a.x + ((b.x - a.x) * i) / steps)
          const y = Math.round(a.y + ((b.y - a.y) * i) / steps)
          seq += `m 0 ${x} ${y} 50\nc\nw ${per}\n`
        }
        seq += `u 0\nw 30\nc\n`
        m.write(seq)
        await new Promise((r) => setTimeout(r, Math.max(30, hold > 300 ? 60 : 40)))

        let pausedBack = false
        if (stayPaused) {
          const p2 = await w.call('tap', { x: px, y: py }, 30000)
          pausedBack = p2.ok === true
        }
        return {
          ok: true,
          text: `一步完成：解冻 → 拖 ${args?.pickX},${args?.pickY} → ${args?.dropX},${args?.dropY}（hold ${hold}ms + ${total}ms）${pausedBack ? ' → 已重新暂停' : ''}。截一张确认 COST 和站位；结束时应当仍停在 PAUSE。`,
        }
      },
    },
    {
      name: 'maa_stick',
      description:
        '「划火柴」的近似：点暂停 → 从干员条把干员拖到格子 → 再点一次恢复。⚠️ 实测限制：方舟的**游戏内暂停遮罩会吃掉拖拽手势**（按下就恢复游戏，手势落到干员条上变成"看详情"）。真正意义的划火柴用的是 MuMu 的 **F 时停**（模拟器层冻结，游戏没暂停）+ W 宏，要配合桌面控制工具的 dt_key 发键，不是这个工具。这里保留给"暂停中只是想排个位置"的场景，keepPaused:true 时不会恢复。',
      parameters: {
        type: 'object',
        properties: {
          pickX: { type: 'number', description: '干员卡中心 X（截图坐标）' },
          pickY: { type: 'number', description: '干员卡中心 Y，通常在 690 附近' },
          dropX: { type: 'number', description: '目标格子中心 X' },
          dropY: { type: 'number', description: '目标格子中心 Y' },
          pauseX: { type: 'number', description: '暂停按钮 X，默认 1210' },
          pauseY: { type: 'number', description: '暂停按钮 Y，默认 45' },
          holdMs: { type: 'number', description: '按住多久再移动，默认 260' },
          moveMs: { type: 'number', description: '移动耗时，默认 700' },
          resumeDelayMs: { type: 'number', description: '松手后等多久再恢复，默认 120（越小越"零帧"）' },
          keepPaused: { type: 'boolean', description: 'true = 只排不恢复，留在暂停态自己看（默认 false）' },
        },
        required: ['pickX', 'pickY', 'dropX', 'dropY'],
        additionalProperties: false,
      },
      output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: v.text }] },
      async execute(args) {
        const w = await ensureLoaded()
        const px = Number(args?.pauseX ?? 1210)
        const py = Number(args?.pauseY ?? 45)
        const hit = hitZone(args?.pickX, args?.pickY) || hitZone(args?.dropX, args?.dropY)
        if (hit) return guardBlocked(hit, '划火柴')
        const m = await getMinitouch()

        const p1 = await w.call('tap', { x: px, y: py }, 30000)
        if (p1.ok !== true) return { ok: false, text: `暂停失败：${p1.error}` }
        await new Promise((r) => setTimeout(r, 450))

        const a = m.toPanel(args?.pickX, args?.pickY)
        const b = m.toPanel(args?.dropX, args?.dropY)
        const hold = Math.max(60, Math.min(2000, Number(args?.holdMs ?? 260)))
        const total = Math.max(80, Math.min(4000, Number(args?.moveMs ?? 700)))
        const steps = 14
        const per = Math.max(0, Math.round(total / steps))
        let seq = `d 0 ${a.x} ${a.y} 50\nc\nw ${hold}\n`
        for (let i = 1; i <= steps; i++) {
          const x = Math.round(a.x + ((b.x - a.x) * i) / steps)
          const y = Math.round(a.y + ((b.y - a.y) * i) / steps)
          seq += `m 0 ${x} ${y} 50\nc\nw ${per}\n`
        }
        seq += `u 0\nw 40\nc\n`
        m.write(seq)
        await new Promise((r) => setTimeout(r, Math.max(0, Number(args?.resumeDelayMs ?? 120))))

        if (args?.keepPaused === true) {
          return { ok: true, text: `已暂停并排好 ${args?.pickX},${args?.pickY} → ${args?.dropX},${args?.dropY}，按 keepPaused 没有恢复。截一张看看位置对不对。` }
        }
        const p2 = await w.call('tap', { x: px, y: py }, 30000)
        return {
          ok: p2.ok === true,
          text: p2.ok
            ? `划火柴完成：暂停 → 拖 ${args?.pickX},${args?.pickY} → ${args?.dropX},${args?.dropY} → 恢复。马上截图看 COST 和干员是否落地。`
            : `恢复失败：${p2.error}（画面可能还停在暂停）`,
        }
      },
    },
    {
      name: 'maa_reset',
      description: '销毁 MAA 实例并重新连接：清空任务队列（C API 没有"取消排队任务"，只能重建实例）。用 maa_task 的 run:false 试过参数、又不想让它真跑时，用它把队列丢掉。',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: v.text }] },
      async execute() {
        const w = getWorker()
        const loaded = await w.call('load', {}, 120000)
        if (!loaded.ok) return { ok: false, text: `AsstLoadResource 失败：${cfg.installDir}` }
        await w.call('destroy', {}, 20000)
        const params = lastConnect ?? { address: cfg.address, config: cfg.connectConfig, adb: cfg.adb }
        const res = await w.call('connect', params, 90000)
        if (res.ok) lastConnect = params
        return {
          ok: res.ok === true,
          text: res.ok ? `已重建实例并重连 ${res.address}，任务队列已清空` : `重建后连接失败：${res.error ?? '未 Connected'}`,
        }
      },
    },
    {
      name: 'maa_guard',
      description:
        '看/改安全护栏：action=status 看当前规则与禁区，add 加一个禁区矩形（截图坐标，点/拖/长按落进去就被拒绝），remove 按名字删，mode 开关 safeMode（关掉后 maa_task 不再收敛参数）。默认护栏：不用源石换理智、不喝理智药剂、招募不用加急许可、信用商店只逛不买、刷关次数上限 10。',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['status', 'add', 'remove', 'mode'], description: '要做什么' },
          name: { type: 'string', description: 'add/remove 的禁区名，例如 干员寻访' },
          x1: { type: 'number', description: 'add：矩形左上 X（截图坐标）' },
          y1: { type: 'number', description: 'add：矩形左上 Y' },
          x2: { type: 'number', description: 'add：矩形右下 X' },
          y2: { type: 'number', description: 'add：矩形右下 Y' },
          enabled: { type: 'boolean', description: 'mode：true 开 safeMode，false 关' },
        },
        required: ['action'],
        additionalProperties: false,
      },
      output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: v.text }] },
      async execute(args) {
        const action = String(args?.action ?? 'status')
        if (action === 'add') {
          const name = String(args?.name ?? '').trim()
          if (!name) return { ok: false, text: 'add 需要 name' }
          const z = { name, x1: Number(args?.x1 ?? 0), y1: Number(args?.y1 ?? 0), x2: Number(args?.x2 ?? 0), y2: Number(args?.y2 ?? 0) }
          if (![z.x1, z.y1, z.x2, z.y2].every(Number.isFinite)) return { ok: false, text: 'add 需要 x1/y1/x2/y2 四个数字' }
          const i = guardZones.findIndex((g) => g.name === name)
          if (i >= 0) guardZones[i] = z
          else guardZones.push(z)
          return { ok: true, text: `已${i >= 0 ? '更新' : '新增'}禁区「${name}」：(${z.x1},${z.y1})-(${z.x2},${z.y2})，当前 ${guardZones.length} 条` }
        }
        if (action === 'remove') {
          const name = String(args?.name ?? '').trim()
          const i = guardZones.findIndex((g) => g.name === name)
          if (i < 0) return { ok: false, text: `没有叫「${name}」的禁区` }
          guardZones.splice(i, 1)
          return { ok: true, text: `已删除禁区「${name}」，剩余 ${guardZones.length} 条` }
        }
        if (action === 'mode') {
          safeMode = args?.enabled !== false
          return { ok: true, text: `safeMode = ${safeMode}${safeMode ? '（任务参数会被收敛：不用源石/药剂/加急）' : '（危险：maatask 不再收敛参数）'}` }
        }
        const zones = guardZones.length
          ? guardZones.map((z) => `- ${z.name} (${z.x1},${z.y1})-(${z.x2},${z.y2})`).join('\n')
          : '（空：没有禁区，任何坐标都能点）'
        return {
          ok: true,
          text: [
            `safeMode = ${safeMode}`,
            '任务护栏（safeMode 开时生效，allowRisky:true 可单次跳过）：',
            '- Fight：stone=0（不烧源石）、medicine=0（不喝药剂）、times ≤ 10',
            '- Recruit：expedite=false（不用加急许可）、max_times ≤ 4',
            '- Mall：shopping 默认 false（信用商店只逛不买）',
            '- Award：默认只领 daily + mail',
            '- 未列出的任务类型原样透传',
            `禁区（${guardZones.length} 条）：`,
            zones,
          ].join('\n'),
        }
      },
    },
    {
      name: 'maa_stop',
      description: 'Stop 当前正在跑的任务（AsstStop），不会断开模拟器连接。',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: v.text }] },
      async execute() {
        const w = getWorker()
        const res = await w.call('stop', {}, 20000)
        return { ok: res.ok === true, text: res.ok ? '已请求停止当前任务' : `停止失败：${res.error}` }
      },
    },
    {
      name: 'maa_logs',
      description: '拉取 MAA 回调日志（MaaCore 的 what/details 摘要），用来判断上一步到底发生了什么。',
      parameters: {
        type: 'object',
        properties: { limit: { type: 'number', description: '最多返回几条，默认 40' } },
        additionalProperties: false,
      },
      output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: v.text }] },
      async execute(args) {
        const w = getWorker()
        const d = await w.call('drain', {}, 20000)
        const s = summarize(d.lines)
        const limit = Math.max(1, Math.min(200, Number(args?.limit ?? 40)))
        const lines = s.lines.slice(-limit)
        return {
          ok: true,
          text: lines.length ? `${lines.length} 条${s.completed ? '（含全部完成）' : ''}\n${lines.join('\n')}` : '（队列为空）',
        }
      },
    },
  ]

  for (const def of tools) ctx.tools.register(def)
  registerSkill(ctx, logger)
  try {
    logger?.info?.(`dsh-maa ready: ${tools.length} tools, installDir=${cfg.installDir}`)
  } catch {}
}
