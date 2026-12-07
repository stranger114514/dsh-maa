// smoke: drive MaaCore through the PowerShell worker without touching the original MAA install.
// usage: node scripts/smoke.mjs [installDir] [--task]
import { spawn } from 'node:child_process'
import { existsSync, statSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const WORKER = path.join(HERE, '..', 'maa-worker.ps1')
const installDir = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'D:\\dddddds\\maa-runtime'
const withTask = process.argv.includes('--task')

let pass = 0
let fail = 0
const check = (name, ok, detail = '') => {
  ok ? pass++ : fail++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}

class Worker {
  constructor(dir) {
    this.proc = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-STA', '-File', WORKER, '-MaaDir', dir], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    })
    this.buf = ''
    this.err = ''
    this.next = 1
    this.pending = new Map()
    this.proc.stdout.setEncoding('utf8')
    this.proc.stdout.on('data', (c) => {
      this.buf += c
      let i
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i).trim()
        this.buf = this.buf.slice(i + 1)
        if (!line) continue
        let m
        try {
          m = JSON.parse(line)
        } catch {
          continue
        }
        if (m && m.id !== undefined && this.pending.has(m.id)) {
          const p = this.pending.get(m.id)
          this.pending.delete(m.id)
          p.resolve(m)
        }
      }
    })
    this.proc.stderr.setEncoding('utf8')
    this.proc.stderr.on('data', (c) => {
      this.err += c
    })
  }
  call(op, args = {}, timeout = 90000) {
    const id = this.next++
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`${op} timeout`))
      }, timeout)
      this.pending.set(id, { resolve: (r) => (clearTimeout(t), resolve(r)) })
      this.proc.stdin.write(JSON.stringify({ id, op, ...args }) + '\n')
    })
  }
  stop() {
    try {
      this.proc.stdin.end()
    } catch {}
    try {
      this.proc.kill()
    } catch {}
  }
}

const w = new Worker(installDir)
try {
  check('MaaCore.dll present', existsSync(path.join(installDir, 'MaaCore.dll')), installDir)
  const ver = await w.call('version')
  check('version', ver.ok === true && /^v\d/.test(String(ver.version)), ver.version)

  const load = await w.call('load', {}, 120000)
  check('load resource', load.ok === true, load.ok ? load.version : load.error)

  const conn = await w.call('connect', { address: '127.0.0.1:16384', config: 'MuMuEmulator12' }, 90000)
  check('connect emulator', conn.ok === true, conn.ok ? conn.address : conn.error ?? `ret=${conn.connectReturned}`)

  const shotDir = path.join(installDir, '..', 'maa-shots')
  mkdirSync(shotDir, { recursive: true })
  const shotPath = path.join(shotDir, `smoke-${Date.now()}.png`)
  const shot = await w.call('shot', { path: shotPath }, 60000)
  check('screencap', shot.ok === true && existsSync(shotPath) && statSync(shotPath).size > 10000, shot.ok ? `${Math.round(shot.bytes / 1024)}KB` : shot.error)

  let totalCallbacks = 0
  if (withTask) {
    await w.call('drain')
    const app = await w.call('append', { type: 'StartUp', params: process.env.MAA_TASK_PARAMS || '{"client_type":"Official"}' })
    check('append StartUp', app.ok === true && app.taskId >= 0, `taskId=${app.taskId}`)
    const started = await w.call('start')
    check('start', started.ok === true)
    const deadline = Date.now() + 120000
    let done = false
    const seen = []
    while (Date.now() < deadline && !done) {
      await new Promise((r) => setTimeout(r, 1500))
      const d = await w.call('drain')
      totalCallbacks += (d.lines ?? []).length
      for (const raw of d.lines ?? []) {
        const tab = String(raw).indexOf('\t')
        const msg = String(raw).slice(0, tab)
        if (msg === '3') done = true
        try {
          const j = JSON.parse(String(raw).slice(tab + 1))
          if (j?.what) seen.push(j.what)
        } catch {}
      }
    }
    check('task completed', done, seen.slice(-8).join(' > '))
  } else {
    totalCallbacks = 0
  }

  const d = await w.call('drain')
  const whats = []
  for (const raw of d.lines ?? []) {
    const tab = String(raw).indexOf('\t')
    try {
      const j = JSON.parse(String(raw).slice(tab + 1))
      if (j?.what) whats.push(j.what)
    } catch {}
  }
  check('callbacks received', totalCallbacks + whats.length > 0, whats.slice(0, 8).join(', '))
  const stop = await w.call('stop')
  check('stop', stop.ok === true)
} catch (e) {
  fail++
  console.log('FAIL fatal — ' + (e?.message ?? e))
} finally {
  if (w.err.trim()) console.log('worker stderr:', w.err.trim().slice(0, 1200))
  w.stop()
}

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
