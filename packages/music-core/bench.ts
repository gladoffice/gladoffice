import { readFileSync } from 'node:fs'
import { parseMusicFile, arrange, MusicRenderer, applyMusicOps } from './src'
import { segmentSpecs, renderSegment, renderScore } from './src/synth/render'
import { reverbPlan, reverberate } from './src/synth/reverb'
const doc = parseMusicFile(readFileSync('../../fixtures/music/morning-light.gladmusic'))
let t = performance.now()
const a = arrange(doc)
const specs = segmentSpecs(doc, a, 44100)
console.log('arrange', (performance.now() - t).toFixed(0), specs.length)
const per: Record<string, number> = {}
t = performance.now()
for (const s of specs) {
  const t0 = performance.now()
  renderSegment(s, doc.seed, 44100)
  per[s.track.id] = (per[s.track.id] ?? 0) + performance.now() - t0
}
console.log(
  'segments',
  (performance.now() - t).toFixed(0),
  Object.fromEntries(Object.entries(per).map(([k, v]) => [k, v.toFixed(0)])),
)
t = performance.now()
const plan = reverbPlan(doc.master.reverb, 44100)
console.log('plan', (performance.now() - t).toFixed(0), plan.scale)
const n = 3_140_000
const l = new Float32Array(n).map(() => Math.random()),
  r = new Float32Array(n).map(() => Math.random())
const ol = new Float32Array(n),
  or = new Float32Array(n)
t = performance.now()
reverberate(plan, l, r, ol, or, 0, 1)
console.log('reverb', (performance.now() - t).toFixed(0))
t = performance.now()
const full = renderScore(doc)
console.log('full', (performance.now() - t).toFixed(0), full.left.length / 44100)
const eng = new MusicRenderer()
t = performance.now()
eng.update(doc)
console.log('engine first', (performance.now() - t).toFixed(0))
const ed = applyMusicOps(doc, [
  { op: 'set_note', section: 'b', bar: 3, note: 1, pitch: 'A5' },
]) as any
t = performance.now()
const u = eng.update(ed.doc)
console.log('engine edit', (performance.now() - t).toFixed(0), u.stats)
