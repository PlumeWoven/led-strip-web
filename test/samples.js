// Writes the samples the Android app's StripTest.kt compares itself with: node test/samples.js > effects.txt
import * as P from '../protocol.js'
for (const name of Object.keys(P.EFFECTS)) for (const style of P.STYLES) for (let t = 0.03; t < 32; t += 0.77) {
  const [c, level] = P.play(name, t, [255, 150, 60], style, [[1, 2, 3], [255, 0, 9]])
  console.log([name, style, t.toFixed(4), ...c, level.toFixed(4)].join('|'))
}
