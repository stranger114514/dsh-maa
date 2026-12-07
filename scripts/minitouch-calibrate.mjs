// minitouch calibration: hold `adb shell <bin> -i` open, send one tap per candidate
// rotation mapping, screencap after each so a human/model can see which one landed.
// usage: node scripts/minitouch-calibrate.mjs [address] [screenshotW] [screenshotH]
import { spawn } from 'node:child_process'
import { writeFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'

const ADB = process.env.MAA_ADB || 'D:\\dddddds\\maa-runtime\\adb\\platform-tools\\adb.exe'
const ADDR = process.argv[2] || '127.0.0.1:16384'
const SW = Number(process.argv[3] || 1280)
const SH = Number(process.argv[4] || 720)
const OUT = 'D:\\dddddds\\maa-shots'

function adb(args, opts = {}) {
  return spawn(ADB, ['-s', ADDR, ...args], { windowsHide: true, ...opts })
}
function adbText(args) {
  return new Promise((resolve, reject) => {
    const p = adb(args)
    let out = ''
    p.stdout.on('data', (c) => (out += c))
    p.on('exit', (code) => (code === 0 ? resolve(out) : reject(new Error(`adb ${args.join(' ')} -> ${code}`))))
  })
}
function shot(file) {
  return new Promise((resolve, reject) => {
    const p = adb(['exec-out', 'screencap', '-p'])
    const chunks = []
    p.stdout.on('data', (c) => chunks.push(c))
    p.on('exit', () => {
      writeFileSync(file, Buffer.concat(chunks))
      resolve(file)
    })
    p.on('error', reject)
  })
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const listings = await adbText(['shell', 'ls', '/data/local/tmp'])
const bin = listings
  .split('\n')
  .map((s) => s.trim())
  .find((s) => /^[0-9a-f]{16}$/.test(s))
if (!bin) throw new Error('minitouch binary not found on device — run MAA connect once so it gets pushed')
console.log('minitouch bin:', bin)

const mt = adb(['shell', `/data/local/tmp/${bin}`, '-i'])
let header = ''
mt.stdout.setEncoding('utf8')
mt.stdout.on('data', (c) => (header += c))
mt.stderr.setEncoding('utf8')
mt.stderr.on('data', (c) => (header += c))
await sleep(1200)
const max = /^\^\s+(\d+)\s+(\d+)\s+(\d+)/m.exec(header)
console.log('minitouch header:\n' + header.trim().slice(0, 400))
const maxX = max ? Number(max[2]) : 1080
const maxY = max ? Number(max[3]) : 1920
console.log(`touch panel: ${maxX}x${maxY} (contacts ${max ? max[1] : '?'})`)

mkdirSync(OUT, { recursive: true })

// candidates: landscape screenshot (X,Y) -> portrait touch (x,y)
const maps = {
  'A_swap': (X, Y) => [Y, maxY - X],
  'B_flip': (X, Y) => [maxX - Y, X],
}
const targets = [
  { name: 'tap-back-arrow', X: 40, Y: 40 },
]

let idx = 0
for (const [mapName, f] of Object.entries(maps)) {
  for (const t of targets) {
    const raw = f(t.X, t.Y)
    const x = Math.max(0, Math.min(raw[0], maxX - 1))
    const y = Math.max(0, Math.min(raw[1], maxY - 1))
    mt.stdin.write(`d 0 ${x} ${y} 50\nc\nw 60\nu 0\nw 40\nc\n`)
    await sleep(900)
    const file = path.join(OUT, `mt-${String(++idx).padStart(2, '0')}-${mapName}.png`)
    await shot(file)
    console.log(`${mapName} ${t.name} (${t.X},${t.Y}) -> touch(${x},${y})  ${file}`)
  }
}

mt.stdin.end()
mt.kill()
console.log('\ndone: look at the files and keep the mapping that actually navigated back')
