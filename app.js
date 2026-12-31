import { EFFECTS, PATTERNS, STYLES, WHITES, hsv, place, same } from './protocol.js?v=4'
import { Strip } from './strip.js?v=4'

const $ = id => document.getElementById(id)
const strip = new Strip()
const css = c => `rgb(${c})`
const make = (into, className, text, tap) => {
  const b = document.createElement('button')
  b.className = className; b.textContent = text; b.onclick = tap
  into.append(b)
  return b
}
const press = (b, yes) => b.setAttribute('aria-pressed', yes)
const range = (input, value) => {
  input.value = value
  input.style.setProperty('--at', (value - input.min) / (input.max - input.min) * 100 + '%')
}

// ---- parts that never change
const whites = WHITES.map(([name, c]) => {
  const b = make($('whites'), '', name, () => strip.color(c)), dot = document.createElement('span')
  dot.className = 'swatch'; dot.style.background = css(c); b.prepend(dot)
  return [b, c]
})
const effects = Object.keys(EFFECTS).map(name => {
  const b = make($('effects'), 'mode', name, () => strip.effect(strip.light.effect === name ? null : name)), bar = document.createElement('i')
  b.append(bar)
  return [b, name, bar]
})
const styles = STYLES.map(name => [make($('styles'), 'pill', name, () => strip.style(name)), name])
const patterns = Array.from({ length: PATTERNS }, (_, i) => {
  const b = make($('patterns'), 'pill', i + 1, () => strip.pattern(strip.light.pattern === i ? null : i))
  b.ariaLabel = `Pattern ${i + 1}`
  return b
})
for (const m of [10, 20, 30, 60]) make($('timer'), 'pill', `${m} min`, () => strip.sleep(m))
const cancel = make($('timer'), 'pill', 'Cancel', () => strip.sleep(null))
press(cancel, true)

// ---- tabs, and the light as it is right now
const tabs = [...document.querySelectorAll('#tabs button')]
function open(name) {
  for (const b of tabs) press(b, b.dataset.tab === name)
  for (const p of document.querySelectorAll('[data-pane]')) p.hidden = p.dataset.pane !== name
  $('pace').hidden = name === 'colour'
}
for (const b of tabs) b.onclick = () => open(b.dataset.tab)
open('modes')
strip.onshine = c => {
  const top = c ? Math.max(...c) : 0, shine = c && css(c.map(v => top ? Math.round(v / top * 255 * Math.sqrt(top / 255)) : 0))
  $('lamp').className = c ? '' : 'pattern'
  $('lamp').style.setProperty('--shine', shine ?? '#0000')
}

// ---- taps and drags
async function choose() {
  $('problem').textContent = ''
  try { await strip.choose() } catch (e) {
    // Bluefy says just "2" when the list is closed
    const closed = /^2$|cancel|chosen|NotFound/i.test(`${e?.name === 'Error' ? '' : e?.name ?? ''}${e?.message ?? e}`)
    $('problem').textContent = closed ? 'No strip was chosen. If it isn\'t in the list, turn on Bluetooth and close MohuanLED everywhere.' : `That didn't work: ${e?.message ?? e}`
  }
}
$('choose').onclick = $('other').onclick = $('again').onclick = choose
$('status').onclick = () => strip.connect()
$('power').onclick = () => strip.power(!strip.light.on)
$('brightness').oninput = e => strip.brightness(e.target.value / 100)
$('speed').oninput = e => strip.speed(+e.target.value)
$('add').onclick = () => strip.favour(strip.light.color)

const wheel = $('wheel')
const pick = e => {
  const box = wheel.getBoundingClientRect(), r = box.width / 2, x = e.clientX - box.left - r, y = e.clientY - box.top - r
  strip.color(hsv((Math.atan2(y, x) * 180 / Math.PI + 360) % 360, Math.min(1, Math.hypot(x, y) / r)))
}
wheel.onpointerdown = e => { if (e.isPrimary) { wheel.setPointerCapture(e.pointerId); pick(e) } }
wheel.onpointermove = e => { if (wheel.hasPointerCapture(e.pointerId)) pick(e) }
wheel.onkeydown = e => {
  const [h, s] = place(strip.light.color), turn = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 }[e.key]
  if (turn) { e.preventDefault(); strip.color(hsv((h + turn + 360) % 360, s || 1)) }
}
addEventListener('contextmenu', e => { if (e.target.closest('#favourites')) e.preventDefault() })

let shown = null
function favourites() {
  if (shown === strip.favourites) return
  shown = strip.favourites
  for (const b of $('favourites').querySelectorAll('.swatch')) b.remove()
  for (const c of shown) {
    let timer, held = false
    const b = make($('favourites'), 'swatch', '', () => { if (!held) strip.color(c) })
    b.style.background = css(c); b.ariaLabel = 'Favourite'; b.color = c
    b.onpointerdown = () => { held = false; timer = setTimeout(() => { held = true; strip.unfavour(c) }, 550) }
    b.onpointerup = b.onpointerleave = b.onpointercancel = () => clearTimeout(timer)
    b.onkeydown = e => { if (e.key === 'Delete' || e.key === 'Backspace') strip.unfavour(c) }
  }
}

// ---- the screen
const STATE = {
  idle: 'Connects at your next change', connecting: 'Connecting…', connected: 'Connected',
  lost: "Can't reach the strip. Tap here to retry",
}
function show() {
  const l = strip.light, bluetooth = !!navigator.bluetooth, intro = !bluetooth || strip.status === 'none'
  $('intro').hidden = !intro
  $('controls').hidden = intro || strip.status === 'starting'
  if (intro) {
    $('why').textContent = !bluetooth
      ? "This browser doesn't give web pages Bluetooth, so it can't reach the strip.\n\nOn iPhone, open this page in Bluefy, a free browser that does."
      : strip.known ? 'The browser needs you to pick the strip again. Close MohuanLED first: the strip takes one connection at a time.'
        : 'Close MohuanLED first: the strip takes one connection at a time. Then pick BJ_LED from the list.'
    $('choose').hidden = !bluetooth; $('bluefy').hidden = bluetooth
    return
  }
  $('state').textContent = STATE[strip.status]
  $('help').hidden = strip.status !== 'lost'
  $('lamp').style.opacity = strip.status === 'lost' ? .15 : 1
  $('reason').textContent = `Close MohuanLED and any other tab with this page. The browser said: ${strip.reason}`
  $('power').setAttribute('aria-checked', l.on)
  const [h, s] = place(l.color), a = h * Math.PI / 180
  $('dot').style.left = 50 + 50 * s * Math.cos(a) + '%'
  $('dot').style.top = 50 + 50 * s * Math.sin(a) + '%'
  $('dot').style.background = css(l.color)
  wheel.setAttribute('aria-valuenow', Math.round(h) % 360)
  range($('brightness'), Math.round(l.brightness * 100))
  $('brightness').disabled = l.pattern !== null
  $('percent').textContent = `${Math.round(l.brightness * 100)}%`
  for (const [b, c] of whites) press(b, same(c, l.color))
  favourites()
  for (const b of $('favourites').querySelectorAll('.swatch')) press(b, same(b.color, l.color))
  $('hold').hidden = !strip.favourites.length
  for (const [b, name, bar] of effects) {
    press(b, l.effect === name)
    const colours = EFFECTS[name].own ? [[0, 0, 0], l.color, [0, 0, 0]] : EFFECTS[name].colours ?? strip.favourites
    bar.style.background = colours.length > 1 ? `linear-gradient(90deg, ${colours.map(css)})` : ''
    if (name === 'My colours') { b.disabled = colours.length < 2 && l.effect !== name; $('few').hidden = colours.length > 1 }
  }
  for (const [b, name] of styles) { press(b, l.style === name); b.disabled = !!EFFECTS[l.effect]?.at }
  patterns.forEach((b, i) => press(b, l.pattern === i))
  range($('speed'), l.speed); $('fast').textContent = l.speed
  cancel.hidden = !l.sleepEndsAt
  $('left').textContent = l.sleepEndsAt ? `Off in ${Math.max(1, Math.ceil((l.sleepEndsAt - Date.now()) / 60_000))} min` : ''
}
strip.onchange = show
setInterval(() => { if (strip.light.sleepEndsAt) show() }, 5000)
show()
if (navigator.bluetooth) strip.recall()
