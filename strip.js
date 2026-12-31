import * as P from './protocol.js?v=4' // the number makes browsers fetch new copies: raise it everywhere at each release

const IDLE_MS = 600_000 // the strip goes deaf on very old connections
const FRAME_MS = 100
const wait = ms => new Promise(r => setTimeout(r, ms))
const limit = (promise, ms) => {
  let timer
  return Promise.race([promise, new Promise((_, no) => { timer = setTimeout(() => no(new Error('It took too long')), ms) })])
    .finally(() => clearTimeout(timer))
}
const store = {
  get(key, or) { try { return JSON.parse(localStorage.getItem('strip.' + key)) ?? or } catch { return or } },
  set(key, value) { try { localStorage.setItem('strip.' + key, JSON.stringify(value)) } catch {} },
}

/**
 * One strip: what it was last told, and the connection it's told over. It never reports back, so changes made
 * with its remote or another phone are unknown here. onchange is called after every change.
 * status: starting, none (no strip chosen, or the browser forgot it), idle, connecting, connected, lost
 */
export class Strip {
  light = { on: false, color: P.WHITES[1][1], brightness: 0.8, speed: 5, style: 'Flow', ...store.get('light', {}), effect: null, pattern: null, sleepEndsAt: null }
  favourites = store.get('favourites', [])
  status = 'starting'
  reason = '' // why the last connection failed
  onchange = () => {}
  onshine = () => {} // called with [r, g, b] each time the strip is given a colour, null when it plays its own pattern
  #device = null; #port = null; #opening = null
  #want = null; #pumping = false; #sent = null
  #hurry = () => {} // cuts short the pause after a frame
  #player = 0; #sleeper = 0; #idle = 0; #dim = 1

  constructor() {
    if (!P.STYLES.includes(this.light.style)) this.light.style = P.STYLES[0]
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { this.#handOver(); this.#rest() } else { this.connect(); this.#stayAwake(); if (this.light.on && this.light.effect) this.#show() }
    })
    addEventListener('pagehide', () => { if (this.busy) this.#handOver(); else this.#close() })
  }

  /** Whether the page itself has to keep going: a streamed effect or the timer. */
  get busy() { return !!(this.light.on && this.light.effect) || !!this.light.sleepEndsAt }
  get known() { return !!store.get('device') }

  #tell(status) { if (status) this.status = status; this.onchange() }
  #set(change) {
    Object.assign(this.light, change)
    const { on, color, brightness, speed, style } = this.light
    store.set('light', { on, color, brightness, speed, style })
    this.#stayAwake()
    this.#tell()
  }

  // ---- the connection

  /** The strip from last time, if the browser lets a page have it back without asking. */
  async recall() {
    let device
    try {
      const id = store.get('device')
      if (id) device = (await limit(navigator.bluetooth.getDevices(), 4000)).find(d => d.id === id)
    } catch {}
    if (this.#device) return
    if (!device) return this.#tell('none')
    this.#take(device)
    this.connect()
  }

  /** Has to be called from a tap: browsers only show their list of devices then. */
  async choose() {
    // the strip announces its name but not the service it's controlled through
    const device = await navigator.bluetooth.requestDevice({ filters: [{ namePrefix: P.NAME }], optionalServices: [P.SERVICE] })
    if (device === this.#device) this.#close()
    else {
      this.#stop(); this.#cancelSleep(); this.#want = null
      this.#close()
      this.#take(device)
    }
    await this.connect()
  }

  #take(device) {
    this.#device = device
    if (device.id) store.set('device', device.id)
    device.addEventListener('gattserverdisconnected', () => {
      if (device !== this.#device || !this.#port) return // whoever is connecting hears of it
      this.#port = this.#sent = null
      this.#tell('idle')
    })
    this.#tell('idle')
  }

  /** Opens the connection ahead of the first change, without touching the light. */
  async connect() {
    if (!this.#device) return false
    if (this.#port && this.#device.gatt.connected) { this.#restartIdle(); return true }
    return this.#opening ??= this.#open().finally(() => { this.#opening = null })
  }

  async #open() {
    const device = this.#device
    this.#port = this.#sent = null
    this.#tell('connecting')
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const server = await limit(device.gatt.connect(), 10_000)
        const service = await limit(server.getPrimaryService(P.SERVICE), 6000)
        const port = await limit(service.getCharacteristic(P.WRITE), 4000)
        await wait(200) // the controller ignores commands sent the instant it connects
        if (!device.gatt.connected) throw new Error('Disconnected')
        if (device !== this.#device) break
        this.#port = port
        this.#restartIdle()
        this.#tell('connected')
        return true
      } catch (e) {
        console.warn('connect', attempt, e)
        this.reason = String(e?.message ?? e)
        try { device.gatt.disconnect() } catch {}
        if (device !== this.#device) break
        await wait(400)
      }
    }
    if (device !== this.#device) { try { device.gatt.disconnect() } catch {}; return this.#open() }
    this.#tell('lost')
    return false
  }

  #close() {
    clearTimeout(this.#idle)
    this.#port = this.#sent = null
    try { this.#device?.gatt.disconnect() } catch {}
    if (this.status === 'connected') this.#tell('idle')
  }
  #restartIdle() { clearTimeout(this.#idle); this.#idle = setTimeout(() => this.#close(), IDLE_MS) }

  /** Out of sight with nothing playing: let go, so other apps can use the strip. */
  #rest() { if (document.hidden && !this.busy && !this.#pumping) this.#close() }

  /**
   * iOS freezes the page moments after it's left, so a mode is passed to the strip's own closest pattern, which runs
   * with nothing connected. Not with the timer on: a pattern can't be dimmed, and nothing would ever switch it off.
   */
  #handOver() {
    const l = this.light
    if (!this.#player || l.sleepEndsAt) return
    this.#stop()
    const i = P.alone(l.effect, l.color, l.style, this.favourites)
    if (i === null) this.#order('solid', P.dimmed(P.EFFECTS[l.effect].colours[0], l.brightness))
    else this.#order('pattern', i, l.speed)
    this.#hurry()
  }

  async #write(bytes) {
    const port = this.#port
    if (!port) throw new Error('Not connected')
    await limit(port.writeValueWithoutResponse ? port.writeValueWithoutResponse(bytes) : port.writeValue(bytes), 2000)
  }

  // ---- telling the strip, newest order only

  #order(kind, ...args) { this.#want = { kind, args, key: JSON.stringify([kind, args]) }; this.#pump() }
  async #pump() {
    if (this.#pumping) return
    this.#pumping = true
    while (this.#want) {
      const order = this.#want
      this.#want = null
      await this.#deliver(order)
    }
    this.#pumping = false
    this.#rest()
  }

  async #deliver({ kind, args, key }) {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!await this.connect()) {
        if (this.#player) await wait(5000)
        return
      }
      if (key === this.#sent) return
      try {
        const asleep = !this.#sent || this.#sent === '["off",[]]'
        if (kind === 'off') { // black as well as "off": some BJ_LED_M reportedly ignore the power command
          await this.#write(P.color(P.BLACK)); await wait(60); await this.#write(P.off())
        } else {
          if (asleep) { await this.#write(P.on(kind === 'solid' ? args[0] : this.light.color)); await wait(80) }
          const bytes = kind === 'solid' ? P.color(args[0]) : P.pattern(...args)
          await this.#write(bytes)
          if (document.hidden && !this.#player) { await wait(60); await this.#write(bytes) } // the last word: worth saying twice
        }
        this.#sent = key
        this.onshine(kind === 'solid' ? args[0] : kind === 'off' ? P.BLACK : null)
        await Promise.race([wait(FRAME_MS), new Promise(r => { this.#hurry = r })])
        return
      } catch (e) {
        console.warn('write', e)
        this.reason = String(e?.message ?? e)
        this.#close()
      }
    }
    this.#tell('lost')
  }

  /** Sends whatever the light should now be. */
  #show() {
    const l = this.light
    if (!l.on || !l.effect) this.#stop()
    if (!l.on) this.#order('off')
    else if (l.pattern !== null) this.#order('pattern', l.pattern, l.speed)
    else if (l.effect) this.#play()
    else this.#order('solid', P.dimmed(l.color, l.brightness * this.#dim))
  }

  #play() {
    if (this.#player) return
    let t = 0
    const step = () => {
      const l = this.light, [c, level] = P.play(l.effect, t, l.color, l.style, this.favourites)
      this.#order('solid', P.dimmed(c, level * l.brightness * this.#dim))
      t += FRAME_MS / 1000 * P.pace(l.speed)
    }
    this.#player = setInterval(step, FRAME_MS)
    step()
  }
  #stop() { clearInterval(this.#player); this.#player = 0 }

  // ---- what the screen asks for

  power(on) { if (!on) this.#cancelSleep(); this.#set({ on }); this.#show() }
  color(color) { this.#set({ on: true, color, pattern: null, effect: P.EFFECTS[this.light.effect]?.own ? this.light.effect : null }); this.#show() }
  brightness(brightness) { this.#set({ on: true, brightness }); this.#show() }
  speed(speed) { this.#set({ speed }); if (this.light.on) this.#show() }
  style(style) { this.#set({ style }) }
  effect(effect) { this.#set({ on: true, effect, pattern: null }); this.#show() }
  pattern(pattern) { this.#set({ on: true, pattern, effect: null }); this.#show() }

  /** Fades out, then switches off. The strip's own patterns can't be dimmed, so those just stop. */
  sleep(minutes) {
    this.#cancelSleep()
    if (!minutes) { this.#set({}); if (this.light.on) this.#show(); return }
    const total = minutes * 60_000, end = Date.now() + total
    this.#set({ on: true, sleepEndsAt: end })
    this.#show()
    this.#sleeper = setInterval(() => {
      const left = end - Date.now()
      if (left <= 0) return this.power(false)
      this.#dim = left / total
      if (!this.light.effect && this.light.pattern === null) this.#show()
    }, 1000)
  }
  #cancelSleep() { clearInterval(this.#sleeper); this.#sleeper = 0; this.#dim = 1; this.light.sleepEndsAt = null }

  favour(c) { this.#favourites([c, ...this.favourites.filter(f => !P.same(f, c))].slice(0, 18)) }
  unfavour(c) { this.#favourites(this.favourites.filter(f => !P.same(f, c))) }
  #favourites(list) { this.favourites = list; store.set('favourites', list); this.#tell() }

  // ---- iOS stops the page when the screen locks, so keep it on while the page is needed
  #lock = null; #locking = false
  async #stayAwake() {
    if (!this.busy) { this.#lock?.release().catch(() => {}); this.#lock = null; return }
    if (document.hidden || this.#locking || (this.#lock && !this.#lock.released)) return
    this.#locking = true
    try { this.#lock = await navigator.wakeLock?.request('screen') ?? null } catch {} finally { this.#locking = false }
    if (this.#lock && !this.busy) this.#stayAwake()
  }
}
