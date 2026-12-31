import test from 'node:test'
import assert from 'node:assert/strict'
import * as P from '../protocol.js'
const hex = b => Buffer.from(b).toString('hex')

// frames captured from MohuanLED, the same ones as the Android app's StripTest.kt
test('frames match MohuanLED', () => {
  assert.equal(hex(P.off()), '6996020100')
  assert.equal(hex(P.on([255, 255, 255])).slice(0, 16), '6996060101ffffff')
  assert.equal(hex(P.color([127, 0, 0])), '699605027f00007f')
  assert.equal(hex(P.color([255, 255, 255])), '69960502ffffffff')
  assert.equal(hex(P.pattern(22, 10)), '699603040001')
  assert.equal(hex(P.pattern(22, 1)), '69960304000a')
  assert.equal(hex(P.pattern(21, 10)), '699603031501')
  assert.equal(hex(P.pattern(P.PATTERNS - 1, 10)), '699603040901')
})
test('hues', () => {
  assert.deepEqual([0, 120, 240].map(h => P.hsv(h, 1)), [[255, 0, 0], [0, 255, 0], [0, 0, 255]])
  assert.deepEqual(P.hsv(77, 0), [255, 255, 255])
  for (let h = 0; h < 360; h += 7) assert.ok(Math.abs(P.place(P.hsv(h, 1))[0] - h) < 0.3, `hue ${h}`)
})
test('dimming', () => {
  assert.deepEqual(P.dimmed([255, 255, 255], 0), [0, 0, 0])
  assert.deepEqual(P.dimmed([255, 128, 0], 1), [255, 128, 0])
  assert.deepEqual(P.dimmed([255, 128, 0], 0.02), [1, 1, 0])
})
test('effects stay in range', () => {
  for (const [name, at] of Object.entries(P.EFFECTS)) for (let i = 0; i <= 20000; i++) {
    const [c, level] = at(i * 0.1, [255, 150, 60])
    assert.ok(c.length === 3 && c.every(v => Number.isInteger(v) && v >= 0 && v <= 255) && level >= 0 && level <= 1.0001, `${name} ${i} ${c} ${level}`)
  }
})
