// The real page in headless Chrome at iPhone size, with a pretend strip behind navigator.bluetooth.
// node test/page.js [folder for screenshots]
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = new URL('..', import.meta.url).pathname, shots = process.argv[2]
const wait = ms => new Promise(r => setTimeout(r, ms))
const types = { js: 'text/javascript', css: 'text/css', html: 'text/html' }
// under a subfolder, as on GitHub Pages
const web = createServer((q, r) => {
  const f = q.url.split('?')[0].replace(/^\/led\//, '') || 'index.html'
  try { const body = readFileSync(root + f); r.setHeader('content-type', types[f.split('.').pop()] ?? ''); r.end(body) } catch { r.statusCode = 404; r.end() }
}).listen(0, '127.0.0.1')
await new Promise(r => web.on('listening', r))
const page = `http://127.0.0.1:${web.address().port}/led/`

const profile = mkdtempSync(join(tmpdir(), 'led-page-'))
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile, '--no-first-run', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
const port = await new Promise(r => chrome.stderr.on('data', d => { const m = String(d).match(/127\.0\.0\.1:(\d+)/); if (m) r(m[1]) }))
const target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page')
const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise(r => { ws.onopen = r })
let id = 0; const pending = new Map(), errors = []
ws.onmessage = e => {
  const m = JSON.parse(e.data)
  if (m.id) { const [ok, no] = pending.get(m.id); pending.delete(m.id); m.error ? no(new Error(m.error.message)) : ok(m.result) }
  else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text)
  else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(m.params.entry.text)
}
const call = (method, params = {}) => new Promise((ok, no) => { pending.set(++id, [ok, no]); ws.send(JSON.stringify({ id, method, params })) })
const run = async js => { const r = await call('Runtime.evaluate', { expression: js, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(js + ' ' + JSON.stringify(r.exceptionDetails)); return r.result.value }
const shot = async name => { if (shots) writeFileSync(join(shots, name + '.png'), Buffer.from((await call('Page.captureScreenshot')).data, 'base64')) }
async function until(what, js, ms = 5000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(40)) if (await run(js)) return
  await shot('stuck'); throw new Error(`gave up waiting for ${what}; log ${await log()}`)
}
const log = () => run('window.sent?.join(" ")')
const clear = () => run('window.sent.length = 0')
const at = async (sel, fx = .5, fy = .5) => {
  const b = await run(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(sel.split('|')[0])})].find(e => !${JSON.stringify(sel.split('|')[1] ?? '')} || e.textContent === ${JSON.stringify(sel.split('|')[1] ?? '')}); const pane = e.closest('[data-pane]'); if (pane?.hidden) document.querySelector('[data-tab=' + pane.dataset.pane + ']').click(); e.scrollIntoView({block:'center',inline:'center'}); const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height] })()`)
  return [b[0] + b[2] * fx, b[1] + b[3] * fy]
}
const touch = (type, p) => call('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p[0], y: p[1] }] : [] })
async function tap(sel, fx, fy, hold = 30) { const p = await at(sel, fx, fy); await touch('touchStart', p); await wait(hold); await touch('touchEnd') }
const state = text => until(text, `document.getElementById('state').textContent.startsWith(${JSON.stringify(text)})`)
const last = frame => until(frame, `window.sent.at(-1) === ${JSON.stringify(frame)}`)

const mock = `
if (!location.hash.includes('none')) {
  window.sent = []; window.reach = true; window.connects = 0
  class Device extends EventTarget {
    id = 'strip-1'; name = 'BJ_LED_M'
    gatt = { connected: false,
      connect: async () => { window.connects++; await new Promise(r => setTimeout(r, 50)); if (!window.reach) throw new Error('unreachable'); this.gatt.connected = true; return this.gatt },
      disconnect: () => { if (this.gatt.connected) { this.gatt.connected = false; window.sent.push('bye'); this.dispatchEvent(new Event('gattserverdisconnected')) } },
      getPrimaryService: async s => { if (!s.startsWith('0000eea0')) throw new Error('service'); return { getCharacteristic: async c => { if (!c.startsWith('0000ee01')) throw new Error('char')
        return { writeValueWithoutResponse: async b => { if (!this.gatt.connected) throw new Error('gone'); if (window.at && performance.now() - window.at < 40) window.rushed = true; window.at = performance.now(); window.sent.push([...b].map(v => v.toString(16).padStart(2, '0')).join('')) } } } } } }
  }
  window.strip = new Device()
  Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: {
    requestDevice: async o => { window.asked = o; if (window.refuse) throw '2'; return window.strip },
    ...(location.hash.includes('forgets') ? {} : { getDevices: async () => localStorage.getItem('strip.device') ? [window.strip] : [] }) } })
  const later = window.setTimeout; window.setTimeout = (f, ms, ...a) => later(f, ms === 600000 && window.hurry ? 300 : ms, ...a)
  window.lock = 0
  navigator.wakeLock && (navigator.wakeLock.request = async () => { window.lock++; const l = { released: false, release: async () => { if (!l.released) { l.released = true; window.lock-- } } }; return l })
}`
let nth = 0
const open = async (hash = '') => { await call('Page.navigate', { url: page + '?' + ++nth + '#' + hash }); await until('the page', `location.search === '?${nth}' && document.readyState === 'complete' && (!document.getElementById('intro').hidden || !document.getElementById('controls').hidden)`) }
const step = async (name, f) => { await f(); console.log('ok', name) }

let failed
try {
  await call('Page.enable'); await call('Runtime.enable'); await call('Log.enable')
  await call('Emulation.setDeviceMetricsOverride', { width: 393, height: 760, deviceScaleFactor: 2, mobile: true })
  await call('Emulation.setTouchEmulationEnabled', { enabled: true })
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `if (location.hash.includes('none')) Object.defineProperty(navigator, 'bluetooth', { value: undefined })\n` + mock })

  await step('no Bluetooth is explained', async () => {
    await open('none'); await shot('1-no-bluetooth')
    assert.ok(await run(`document.getElementById('why').textContent.includes('Bluefy') && document.getElementById('choose').hidden && !document.getElementById('bluefy').hidden`))
  })
  await step('closing the list, then connecting, leaves the light alone', async () => {
    await open(); await run('window.refuse = true'); await tap('#choose')
    await until('the message', `document.getElementById('problem').textContent.startsWith('No strip was chosen')`); await shot('2-choose')
    await run('window.refuse = false'); await tap('#choose'); await state('Connected')
    assert.deepEqual(await run('window.asked'), { filters: [{ namePrefix: 'BJ_LED' }], optionalServices: ['0000eea0-0000-1000-8000-00805f9b34fb'] })
    assert.equal(await log(), '')
  })
  await step('colour from the wheel', async () => {
    await tap('#wheel', .99, .5)
    await until('red', `/^69960601019.+ 69960502/.test(window.sent.join(' ')) || window.sent.length === 2`)
    const [on, color] = (await log()).split(' ')
    assert.match(on, /^6996060101a3/); assert.match(color, /^69960502a3/) // 255 at 80% is 163
    await shot('3-controls')
  })
  await step('dragging the wheel is paced and ends on the newest colour', async () => {
    await clear(); await run('window.rushed = false')
    const from = await at('#wheel', .5, .5), began = Date.now(); await touch('touchStart', from)
    for (let i = 0; i <= 30; i++) { await touch('touchMove', [from[0] - i * 5, from[1]]); await wait(12) }
    await touch('touchEnd'); await wait(350); const most = (Date.now() - began) / 100 + 1 // one frame per 100 ms, however slow the drag was
    const n = await run('window.sent.length'), rgb = await run(`getComputedStyle(document.getElementById('dot')).backgroundColor`)
    const want = rgb.match(/\d+/g).map(v => Math.round(v * .64).toString(16).padStart(2, '0')).join('')
    assert.ok(n > 2 && n <= most, `${n} frames, at most ${most}`); assert.ok((await run('window.sent.at(-1)')).startsWith('69960502' + want), `${rgb} ${await log()}`)
    assert.equal(await run('window.rushed'), false)
  })
  await step('white and brightness', async () => {
    await tap('#whites button|Daylight'); await last('69960502a3a3a3a3')
    await run(`(() => { const b = document.getElementById('brightness'); b.value = 50; b.dispatchEvent(new Event('input')) })()`); await last('6996050240404040')
    await run(`(() => { const b = document.getElementById('brightness'); b.value = 100; b.dispatchEvent(new Event('input')) })()`); await last('69960502ffffffff')
  })
  await step('favourites are added, used and removed by holding', async () => {
    await tap('#add'); await tap('#whites button|Warm'); await tap('#favourites .swatch'); await last('69960502ffffffff')
    await tap('#favourites .swatch', .5, .5, 700); await until('removal', `!document.querySelector('#favourites .swatch')`)
    await tap('#add'); await until('a favourite', `document.querySelector('#favourites .swatch')`)
  })
  await step('effect plays, keeps the screen on, and stops', async () => {
    await clear(); await tap('#effects button|Rainbow'); await wait(1500); await shot('4-effect')
    const n = await run('new Set(window.sent).size'); assert.ok(n >= 6, `${n} colours`); assert.equal(await run('window.lock'), 1)
    await run(`(() => { const b = document.getElementById('speed'); b.value = 9; b.dispatchEvent(new Event('input')) })()`)
    await tap('#effects button|Rainbow'); await last('69960502ffffffff'); await clear(); await wait(400)
    assert.equal(await log(), ''); assert.equal(await run('window.lock'), 0)
  })
  await step('flow, pulse and jump, and a mode from the favourites', async () => {
    const shades = async () => { await clear(); await wait(1200); return run('new Set(window.sent).size') }
    assert.equal(await run(`[...document.querySelectorAll('#effects button')].find(b => b.firstChild.data === 'My colours' || b.textContent === 'My colours').disabled`), true)
    await tap('#effects button|Neon'); await tap('#styles button|Jump'); await wait(300); const jump = await shades()
    await tap('#styles button|Flow'); const flow = await shades()
    await tap('#styles button|Pulse'); const pulse = await shades(); await shot('8-modes')
    assert.ok(flow > jump + 2 && pulse > jump + 2, `flow ${flow}, pulse ${pulse}, jump ${jump}`)
    assert.notEqual(await run(`getComputedStyle(document.getElementById('lamp')).backgroundColor`), 'rgba(0, 0, 0, 0)')
    await tap('#effects button|Heartbeat'); assert.equal(await run(`document.querySelector('#styles button').disabled`), true)
    await tap('#effects button|Heartbeat')
  })
  await step("the strip's own pattern, with speed", async () => {
    await tap('#patterns button|23'); await last('699603040002'); await shot('9-patterns')
    await run(`(() => { const b = document.getElementById('speed'); b.value = 10; b.dispatchEvent(new Event('input')) })()`); await last('699603040001')
    assert.ok(await run(`document.getElementById('brightness').disabled`)); await tap('#patterns button|23'); await last('69960502ffffffff')
  })
  await step('timer fades, and cancelling puts the brightness back', async () => {
    await clear(); await tap('#timer button|10 min'); await until('the label', `document.getElementById('left').textContent === 'Off in 10 min'`); await shot('5-timer')
    await until('dimmer', `window.sent.some(f => f.startsWith('69960502fe') || f.startsWith('69960502fd'))`, 8000)
    await tap('#timer button|Cancel'); await last('69960502ffffffff'); assert.equal(await run(`document.getElementById('left').textContent`), '')
  })
  await step('timer switches off at the end', async () => {
    await tap('#timer button|10 min'); await run('window.now = Date.now; Date.now = () => window.now() + 601000'); await last('6996020100')
    await run('Date.now = window.now'); assert.equal(await run(`document.getElementById('power').ariaChecked`), 'false')
  })
  await step('power on and off', async () => {
    await clear(); await tap('#power'); await last('69960502ffffffff'); await tap('#power'); await last('6996020100')
    assert.equal(await log(), '6996060101ffffffff 69960502ffffffff 6996050200000000 6996020100')
  })
  await step('a dropped connection comes back at the next change', async () => {
    await run('window.strip.gatt.disconnect()'); await state('Connects at your next change'); await clear()
    await tap('#power'); await last('69960502ffffffff'); await state('Connected'); assert.match(await log(), /^6996060101/)
  })
  await step('an effect carries on after a drop', async () => {
    await tap('#effects button|Ocean'); await wait(300); await run('window.strip.gatt.disconnect()'); await clear()
    await until('more colours', 'window.sent.length > 4'); assert.match(await log(), /^6996060101/); await tap('#effects button|Ocean')
  })
  await step("can't reach, then a tap to retry", async () => {
    await run('window.reach = false; window.strip.gatt.disconnect()'); await tap('#power'); await state("Can't reach the strip"); await shot('6-lost')
    assert.ok(await run(`document.getElementById('reason').textContent.endsWith('unreachable')`))
    await run('window.reach = true'); await tap('#status'); await state('Connected'); assert.ok(await run(`document.getElementById('help').hidden`))
    await run('window.reach = false; window.strip.gatt.disconnect()'); await tap('#power'); await state("Can't reach the strip")
    await run('window.reach = true'); await tap('#again'); await state('Connected'); await tap('#power'); await tap('#power')
  })
  await step('lets go when idle, and when out of sight with nothing playing', async () => {
    await run('window.hurry = true'); await tap('#whites button|Warm'); await state('Connects at your next change'); await run('window.hurry = false')
    await tap('#whites button|Soft'); await state('Connected')
    const hide = v => run(`Object.defineProperty(document, 'hidden', { configurable: true, value: ${v} }); document.dispatchEvent(new Event('visibilitychange'))`)
    await hide(true); await state('Connects at your next change'); await hide(false); await state('Connected')
    await tap('#effects button|Candle'); await wait(300); await hide(true); await wait(300); assert.ok(await run('window.strip.gatt.connected')); await hide(false); await tap('#effects button|Candle')
  })
  await step('leaving hands a mode to the strip, and coming back takes it up again', async () => {
    const hide = v => run(`Object.defineProperty(document, 'hidden', { configurable: true, value: ${v} }); document.dispatchEvent(new Event('visibilitychange'))`)
    await run(`(() => { const b = document.getElementById('speed'); b.value = 5; b.dispatchEvent(new Event('input')) })()`)
    await tap('#effects button|Ocean'); await wait(400); await clear(); await hide(true); await wait(500)
    assert.match(await log(), /^(69960502\w+ )?699603030a06 699603030a06$/)
    await clear(); await hide(false); await until('colours again', 'window.sent.filter(f => f.startsWith("69960502")).length > 3')
    await tap('#timer button|10 min'); await clear(); await hide(true); await wait(400); assert.ok(!(await log()).includes('69960303'), await log())
    await hide(false); await tap('#timer button|Cancel'); await tap('#effects button|Ocean'); await wait(300)
  })
  await step('after a reload it reconnects by itself with everything remembered', async () => {
    await wait(300); await open(); await state('Connected'); assert.equal(await log(), '')
    assert.ok(await run(`document.querySelector('#favourites .swatch') && document.querySelector('#whites button:nth-child(3)').ariaPressed === 'true'`))
  })
  await step("a browser that forgets the strip asks for it again", async () => {
    await open('forgets'); assert.ok(await run(`document.getElementById('why').textContent.startsWith('The browser needs you')`)); await tap('#choose'); await state('Connected')
  })
  await step('nothing sticks out sideways, no errors', async () => {
    for (const width of [320, 393]) { await call('Emulation.setDeviceMetricsOverride', { width, height: 760, deviceScaleFactor: 2, mobile: true }); assert.equal(await run('document.documentElement.scrollWidth'), width) }
    await run('scrollTo(0, 1e4)'); await wait(100); await shot('7-bottom')
    assert.deepEqual(errors, [])
  })
} catch (e) { failed = e; console.error(e); await shot('failed') }
ws.close(); web.close(); chrome.kill(); await new Promise(r => chrome.on('exit', r)); rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
process.exit(failed ? 1 : 0)
