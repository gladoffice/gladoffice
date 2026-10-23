// SPDX-License-Identifier: Apache-2.0
/**
 * Render timings of the sample score (docs/spec/music.md, Performance): a full render,
 * the renderer's first update, and a one-bar edit. Run: bun scripts/bench.ts
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { MusicRenderer, applyMusicOps, parseMusicFile, renderScore } from '../src'

const path = fileURLToPath(
  new URL('../../../fixtures/music/morning-light.gladmusic', import.meta.url),
)
const doc = parseMusicFile(readFileSync(path))
const time = <T>(label: string, run: () => T): T => {
  const began = performance.now()
  const result = run()
  console.log(`${label}: ${Math.round(performance.now() - began)} ms`)
  return result
}
const full = time('renderScore (full)', () => renderScore(doc))
console.log(`  ${(full.left.length / full.sampleRate).toFixed(2)} s of audio`)
const renderer = new MusicRenderer()
time('MusicRenderer first update', () => renderer.update(doc))
for (let i = 0; i < 3; i++) {
  const edited = applyMusicOps(doc, [
    { op: 'set_note', section: 'b', bar: 3, note: 1, pitch: 60 + i },
  ])
  if ('failure' in edited) throw new Error(edited.failure.error)
  const update = time(`one-bar edit ${i + 1}`, () => renderer.update(edited.doc))
  console.log(`  rendered ${update.stats.rendered} segment(s)`)
}
