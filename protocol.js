// The strip's commands, and the colours and effects. The Android app's Protocol.kt and Colors.kt do the same sums:
// change both together. Colours are [r, g, b], 0-255.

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

const drift = (...palette) => t => {
  const p = mod(t / 8, palette.length), i = Math.min(palette.length - 1, Math.floor(p))
  return [mix(palette[i], palette[(i + 1) % palette.length], p - i), 1]
}
/** Effects played by streaming colours: (seconds, chosen colour) to [colour, brightness]. The seconds already carry the speed. */
export const EFFECTS = {
  Breathe: (t, base) => [base, 0.15 + 0.85 * (0.5 - 0.5 * Math.sin(2 * Math.PI * t / 6 + Math.PI / 2))],
  Candle: t => {
    const f = clamp(0.5 + 0.25 * Math.sin(t * 5.1) + 0.15 * Math.sin(t * 11.7 + 1) + 0.1 * Math.sin(t * 23.3 + 2))
    return [mix([255, 85, 10], [255, 130, 35], f), 0.6 + 0.4 * f]
  },
  Rainbow: t => [hsv(mod(t * 9, 360), 1), 1],
  Sunset: drift([255, 60, 0], [255, 120, 20], [255, 20, 60], [160, 0, 120]),
  Ocean: drift([0, 40, 255], [0, 160, 200], [0, 255, 140], [0, 90, 255]),
  Forest: drift([20, 255, 0], [120, 200, 0], [0, 200, 60], [200, 160, 0]),
}

/** Speed 1-10 on the slider, 5 being normal. */
export const pace = speed => 2 ** ((speed - 5) / 2)
