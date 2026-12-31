// The strip's commands, and the colours and modes. Colours are [r, g, b], 0-255.

export const SERVICE = '0000eea0-0000-1000-8000-00805f9b34fb'
export const WRITE = '0000ee01-0000-1000-8000-00805f9b34fb'
export const NAME = 'BJ_LED'
export const BLACK = [0, 0, 0]

// 69 96 <length> <payload>, with no checksum and no reply. These are the full frames MohuanLED sends:
// the last colour byte is the strongest channel.
const frame = (...payload) => Uint8Array.of(0x69, 0x96, ...payload)
export const on = c => frame(0x06, 0x01, 0x01, ...c, Math.max(...c))
export const off = () => frame(0x02, 0x01, 0x00)
export const color = c => frame(0x05, 0x02, ...c, Math.max(...c))

/** The strip's own patterns come in two sets: 03 (0-21) and 04 (0-9). Speed is 1 slow to 10 fast. */
export const PATTERNS = 32
export const pattern = (i, speed) => frame(0x03, i < 22 ? 0x03 : 0x04, i < 22 ? i : i - 22, 11 - Math.min(10, Math.max(1, speed)))

const mod = (a, n) => ((a % n) + n) % n
const clamp = (v, low = 0, high = 1) => Math.min(high, Math.max(low, v))
export const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t))
export const same = (a, b) => a.every((v, i) => v === b[i])

/** level is 0-1 as the eye judges it. A lit channel never rounds down to nothing. */
export function dimmed(c, level) {
  if (level <= 0) return BLACK
  const k = Math.min(1, level) ** 2
  return c.map(v => v === 0 ? 0 : Math.max(v > 60 ? 1 : 0, Math.round(v * k)))
}

export function hsv(hue, sat) {
  return [5, 3, 1].map(n => {
    const k = mod(n + hue / 60, 6)
    return Math.round(255 * (1 - sat * Math.max(0, Math.min(k, 4 - k, 1))))
  })
}

/** Where a colour sits on the wheel: hue in degrees and saturation 0-1. */
export function place([r, g, b]) {
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b)
  if (!d) return [0, 0]
  const h = max === r ? (g - b) / d : max === g ? 2 + (b - r) / d : 4 + (r - g) / d
  return [mod(h * 60, 360), d / max]
}

/** Whites mixed from red, green and blue; the strip has no white LEDs. */
export const WHITES = [
  ['Candle', [255, 110, 20]], ['Warm', [255, 150, 60]], ['Soft', [255, 190, 120]],
  ['Neutral', [255, 225, 185]], ['Daylight', [255, 255, 255]],
]

/** Ways of going through a mode's colours. The strip can only show one colour all the way along at any moment. */
export const STYLES = ['Flow', 'Pulse', 'Jump']
const swell = f => Math.sin(Math.PI * f) ** 2
const through = (palette, t, style) => {
  const p = mod(t / { Flow: 3, Pulse: 3, Jump: 2 }[style], palette.length), i = Math.min(palette.length - 1, Math.floor(p)), f = p - i
  if (style === 'Pulse') return [palette[i], 0.12 + 0.88 * swell(f)]
  return [mix(palette[i], palette[(i + 1) % palette.length], style === 'Flow' ? f : Math.max(0, (f - 0.9) / 0.1)), 1]
}
const beat = (f, at) => Math.max(0, 1 - Math.abs(f - at) / 0.09)

/** colours: gone through in the chosen style, or only a preview when the mode has its own at(). own: uses the chosen colour. */
export const EFFECTS = {
  Rainbow: { colours: [[255, 0, 0], [255, 255, 0], [0, 255, 0], [0, 255, 255], [0, 0, 255], [255, 0, 255]] },
  Ocean: { colours: [[0, 0, 255], [0, 200, 255], [0, 255, 120], [70, 0, 255]] },
  Sunset: { colours: [[255, 40, 0], [255, 170, 0], [255, 0, 90], [120, 0, 200]] },
  Aurora: { colours: [[0, 255, 70], [0, 180, 255], [110, 0, 255], [255, 0, 170]] },
  Neon: { colours: [[255, 0, 140], [0, 220, 255], [140, 0, 255]] },
  Lava: { colours: [[255, 0, 0], [255, 110, 0], [130, 0, 0], [255, 190, 0]] },
  Forest: { colours: [[0, 255, 0], [190, 255, 0], [0, 140, 40], [255, 170, 0]] },
  'Fire and ice': { colours: [[255, 50, 0], [0, 90, 255]] },
  Candy: { colours: [[255, 0, 130], [120, 230, 255], [255, 210, 60], [170, 80, 255]] },
  Christmas: { colours: [[255, 0, 0], [0, 255, 0], [255, 150, 60]] },
  Party: { colours: [[255, 0, 0], [0, 0, 255], [255, 200, 0], [255, 0, 200], [0, 255, 60], [0, 220, 255]] },
  'My colours': { colours: null },
  Breathe: { own: true, at: (t, base) => [base, 0.15 + 0.85 * (0.5 - 0.5 * Math.sin(2 * Math.PI * t / 6 + Math.PI / 2))] },
  Heartbeat: { own: true, at: (t, base) => { const f = mod(t / 4, 1); return [base, 0.25 + 0.75 * Math.max(beat(f, 0.12), 0.8 * beat(f, 0.34))] } },
  Candle: { colours: [[255, 85, 10], [255, 130, 35]], at: t => {
    const f = clamp(0.5 + 0.25 * Math.sin(t * 5.1) + 0.15 * Math.sin(t * 11.7 + 1) + 0.1 * Math.sin(t * 23.3 + 2))
    return [mix([255, 85, 10], [255, 130, 35], f), 0.6 + 0.4 * f]
  } },
  Storm: { colours: [[10, 30, 160], [220, 230, 255], [10, 30, 160]], at: t => {
    const s = mod(t, 7)
    if ((s >= 3 && s < 3.2) || (s >= 3.7 && s < 4)) return [[220, 230, 255], 1]
    return [[10, 30, 160], 0.4 + 0.15 * Math.sin(t * 0.9)]
  } },
}
/** Colour and brightness of a mode at t seconds; t already carries the speed. */
export function play(name, t, base, style, favourites) {
  const e = EFFECTS[name]
  if (e.at) return e.at(t, base)
  return through(e.colours ?? (favourites.length ? favourites : [base]), t, style)
}

/**
 * What the strip can keep doing by itself, with nothing connected, that comes closest to a mode: one of its own
 * patterns, or null to hold a steady colour. Set 03 as other BJ_LED projects name it: 1-7 fades in red, green, blue,
 * yellow, cyan, magenta, white; 8 red-green, 9 red-blue, 10 green-blue; 11 rainbow; 20 jumps.
 */
const ALONE = { Rainbow: 11, Ocean: 10, Sunset: 8, Aurora: 10, Neon: 9, Lava: 1, Forest: 2, 'Fire and ice': 9, Candy: 6, Christmas: 8, Party: 20, Candle: null, Storm: 3 }
const FADES = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0], [0, 255, 255], [255, 0, 255], [255, 255, 255]]
export function alone(name, base, style, favourites) {
  if (name === 'Rainbow' && style === 'Jump') return 20
  if (name in ALONE) return ALONE[name]
  const c = name === 'My colours' && favourites.length ? favourites[0] : base, top = Math.max(...c) || 1
  const far = FADES.map(f => Math.hypot(...f.map((v, i) => v - c[i] * 255 / top)))
  return 1 + far.indexOf(Math.min(...far))
}

/** Speed 1-10 on the slider, 5 being normal. */
export const pace = speed => 2 ** ((speed - 5) / 2)
