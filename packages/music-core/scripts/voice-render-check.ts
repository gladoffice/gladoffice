// SPDX-License-Identifier: Apache-2.0
/**
 * The library render check (docs/spec/music.md, Instrument sounds as data): renders every
 * music library piece with a baseline music-core (a checkout from before a synthesizer
 * change) and with this one, and compares the samples. With `--kept N`, every Nth piece
 * is also rendered with every track keeping its sound (`setMaster {keepSounds: true}`).
 * Prints one JSON line per piece, then a summary. No audio is played or written.
 *
 *   bun scripts/voice-render-check.ts <baseline music-core dir> [--shard i/n] [--kept N] [--sr 44100] [--skip N]
 *
 * `--skip N` resumes a shard after its first N pieces. `--base-pieces <dir>` renders the
 * baseline from that folder's copy of each piece (the pieces as they were before a change to
 * them), else from the same file. The exit status is 1 when any render differs.
 *
 * The baseline directory needs the repository's node_modules on its path (a symlink).
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { applyMusicOps, parseMusicFile, renderScore, type MusicDoc } from '../src'
import { loadDataFromDisk } from '../src/synth/data-disk'

const args = process.argv.slice(2)
const option = (name: string) => {
  const at = args.indexOf(name)
  return at < 0 ? undefined : args[at + 1]
}
const baseDir = resolve(args[0] ?? '')
const [shard, shards] = (option('--shard') ?? '0/1').split('/').map(Number) as [number, number]
const keptEvery = Number(option('--kept') ?? 0)
const sampleRate = Number(option('--sr') ?? 44_100)

type Render = (
  doc: MusicDoc,
  options: { sampleRate: number },
) => {
  left: Float32Array
  right: Float32Array
}
const base = (await import(join(baseDir, 'src/index.ts'))) as {
  parseMusicFile: (text: string) => MusicDoc
  renderScore: Render
}
const baseData = (await import(join(baseDir, 'src/synth/data-disk.ts'))) as {
  loadDataFromDisk: () => void
}
baseData.loadDataFromDisk()
loadDataFromDisk()

/** Whether two renders hold the same bytes, and their largest difference. */
function compare(a: ReturnType<Render>, b: ReturnType<Render>) {
  if (a.left.length !== b.left.length) return { same: false, maxDiff: Infinity }
  let same = true
  let maxDiff = 0
  for (const [x, y] of [
    [a.left, b.left],
    [a.right, b.right],
  ] as const)
    for (let i = 0; i < x.length; i++)
      if (x[i] !== y[i] || Object.is(x[i], -0) !== Object.is(y[i], -0)) {
        same = false
        maxDiff = Math.max(maxDiff, Math.abs(x[i]! - y[i]!))
      }
  return { same, maxDiff }
}

const dir = new URL('../../music-library/library/pieces/', import.meta.url)
const pieces = readdirSync(dir)
  .filter((name) => name.endsWith('.gladmusic'))
  .sort()
  .filter((_, i) => i % shards === shard)
  .slice(Number(option('--skip') ?? 0))
let identical = 0
let worst = 0
let keptIdentical = 0
let keptCount = 0
const began = performance.now()
for (const [i, name] of pieces.entries()) {
  const text = readFileSync(new URL(name, dir), 'utf8')
  const basePieces = option('--base-pieces')
  const baseText = basePieces ? readFileSync(join(resolve(basePieces), name), 'utf8') : text
  const before = base.renderScore(base.parseMusicFile(baseText), { sampleRate })
  const doc = parseMusicFile(text)
  const now = compare(before, renderScore(doc, { sampleRate }))
  if (now.same) identical++
  worst = Math.max(worst, now.maxDiff)
  const line: Record<string, unknown> = {
    piece: name,
    seconds: before.left.length / sampleRate,
    ...now,
  }
  if (keptEvery && i % keptEvery === 0) {
    const kept = applyMusicOps(doc, [{ op: 'setMaster', keepSounds: true }])
    if ('failure' in kept) throw new Error(kept.failure.error)
    const result = compare(before, renderScore(kept.doc, { sampleRate }))
    keptCount++
    if (result.same) keptIdentical++
    worst = Math.max(worst, result.maxDiff)
    line.kept = result
  }
  console.log(JSON.stringify(line))
}
console.log(
  JSON.stringify({
    summary: true,
    shard: `${shard}/${shards}`,
    sampleRate,
    pieces: pieces.length,
    identical,
    kept: keptCount,
    keptIdentical,
    maxDiff: worst,
    minutes: (performance.now() - began) / 60_000,
  }),
)
if (identical !== pieces.length || keptIdentical !== keptCount) process.exitCode = 1
