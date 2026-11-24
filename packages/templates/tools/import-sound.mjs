#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Imports re-scored video templates' sound (template-semantics.md, Sound and captions, Sound
 * file): each delivery folder holds `master.wav` (the mastered mix) and a `.glad` made from
 * the template (its `template` names the template id; its one music clip gives the clip's
 * name and timing). For each folder: the film must equal a video made from the template now,
 * but for its audio (ids aside: the delivery's verify-untouched, done here again); the mix is
 * encoded as the spec says (LAME VBR V2, else V0 when V2 misses a check; 44.1 kHz), its integrated loudness must stay within
 * `--tolerance` LU of the master and its true peak at or below `--peak` (-2 dBTP); the
 * file is written to `assets/img/<id>.mp3`; the template's `audio` is replaced by the one
 * clip `asset:<id>.mp3` (only that block of the JSON changes: visuals, texts and ids stay as
 * they are). Then the sound checks run, and the template's stale translations must not grow.
 * Pack the new files after a review: `bun run assets:pack` (README-sound-import.md).
 *
 *   node tools/import-sound.mjs <delivery dir> [--only <folder,…>] [--tolerance 0.1] [--peak -2] [--dry]
 *
 * `<delivery dir>` holds one folder per template (any folder with a .glad and master.wav).
 * A template that fails any check is held (not imported) with its reason; the others are
 * imported, and the run exits 1.
 */
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { copyFileUnshared } from '../../../tools/packs/unshared.mjs'
import { ASSET_LIMITS } from '../scripts/assets-core.mjs'
import { loadCatalog, soundProblems } from '../scripts/validate-core.mjs'
import { staleTranslations } from '../scripts/translation-sources.mjs'
import {
  ENCODINGS,
  encodingProblems,
  loudness,
  replaceAudio,
  soundClip,
  untouchedProblem,
} from './import-sound-core.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const TEMPLATES = join(root, 'templates')
const PICTURES = join(root, 'assets', 'img')
const CLI = join(root, '..', 'cli', 'bin', 'gladoffice')

const args = process.argv.slice(2)
const option = (name, fallback) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : fallback
}
const delivery = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'))
if (!delivery) {
  console.error('usage: import-sound.mjs <delivery dir> [--only a,b] [--tolerance 0.1] [--dry]')
  process.exit(2)
}
const only = option('--only', '')?.split(',').filter(Boolean)
const tolerance = Number(option('--tolerance', '0.1'))
const maxPeak = Number(option('--peak', '-2'))
const dry = args.includes('--dry')

const folders = readdirSync(delivery)
  .filter((f) => statSync(join(delivery, f)).isDirectory())
  .filter((f) => !only.length || only.includes(f))
  .sort()
const catalog = loadCatalog()
const work = mkdtempSync(join(tmpdir(), 'import-sound-'))
process.on('exit', () => rmSync(work, { recursive: true, force: true }))
let failed = 0
for (const folder of folders) {
  const dir = join(delivery, folder)
  const glad = readdirSync(dir).find((f) => f.endsWith('.glad'))
  const wav = join(dir, 'master.wav')
  if (!glad || !existsSync(wav)) continue
  try {
    const doc = JSON.parse(readFileSync(join(dir, glad), 'utf8'))
    const id = doc.template
    const file = join(TEMPLATES, `${id}.json`)
    if (typeof id !== 'string' || !existsSync(file)) throw new Error(`no template "${id}"`)
    const music = (doc.audio ?? []).filter((c) => c.track === 'music')
    if (music.length !== 1 || doc.audio.length !== 1)
      throw new Error(
        `the .glad needs exactly one audio clip, on the music lane (${doc.audio?.length ?? 0})`,
      )
    // only the audio changed: the film against a video made from the template as it is
    const fresh = join(work, `${id}.glad`)
    const made = spawnSync(CLI, ['design', 'create', '--template', id, '--out', fresh, '--json'], {
      encoding: 'utf8',
      maxBuffer: 1 << 28,
    })
    if (made.status !== 0) throw new Error(`design create: ${made.stdout}${made.stderr}`)
    const changed = untouchedProblem(JSON.parse(readFileSync(fresh, 'utf8')), doc)
    if (changed) throw new Error(`not untouched: ${changed}`)
    // LAME V2 first; V0 when V2 misses the loudness or peak check (template-semantics.md,
    // Sound file, Format)
    const master = loudness(wav)
    const mp3 = join(work, `${id}.mp3`)
    let encoded = { lufs: NaN, peak: NaN }
    let bytes = 0
    let quality
    const misses = []
    for (const q of ENCODINGS) {
      const enc = spawnSync(
        'ffmpeg',
        [
          '-hide_banner',
          '-loglevel',
          'error',
          '-y',
          '-i',
          wav,
          '-c:a',
          'libmp3lame',
          '-q:a',
          q,
          '-ar',
          '44100',
          mp3,
        ],
        { encoding: 'utf8' },
      )
      if (enc.status !== 0) throw new Error(`ffmpeg: ${enc.stderr}`)
      encoded = loudness(mp3)
      bytes = statSync(mp3).size
      const problems = encodingProblems(
        master,
        { ...encoded, bytes },
        { tolerance, maxPeak, maxBytes: ASSET_LIMITS.soundBytes },
      )
      if (!problems.length) {
        quality = q
        break
      }
      misses.push(`V${q}: ${problems.join(', ')}`)
    }
    if (quality === undefined) throw new Error(misses.join('; '))
    const c = music[0]
    const clip = soundClip(id, c)
    const text = readFileSync(file, 'utf8')
    const next = replaceAudio(text, [clip])
    const template = JSON.parse(next)
    const staleBefore = staleTranslations({ ids: [id] }).length
    const files = new Map(catalog.ASSETS.files)
    files.set(`${id}.mp3`, { bytes, path: mp3 })
    const problems = soundProblems(template, { ...catalog, ASSETS: { ...catalog.ASSETS, files } })
    const staleAfter = staleTranslations({ ids: [id], templates: new Map([[id, template]]) }).length
    if (staleAfter > staleBefore)
      problems.push(`stale translations ${staleBefore} -> ${staleAfter}`)
    if (staleAfter) console.warn(`  note ${id}: ${staleAfter} stale translation item(s), as before`)
    if (problems.length) throw new Error(problems.join('; '))
    if (!dry) {
      copyFileUnshared(mp3, join(PICTURES, `${id}.mp3`))
      writeFileSync(file, next)
    }
    console.log(
      `${dry ? 'checked' : 'imported'} ${folder} -> ${id}: V${quality}, ${(bytes / 1000).toFixed(0)} KB, ${encoded.lufs} LUFS / ${encoded.peak} dBTP (master ${master.lufs} / ${master.peak}), ${c.duration} ms, untouched, replaced ${JSON.parse(text).audio?.length ?? 0} clip(s)`,
    )
  } catch (err) {
    failed++
    console.error(`HELD ${folder}: ${err instanceof Error ? err.message : err}`)
  }
}
if (failed) process.exit(1)
if (!dry)
  console.log(
    'Review, then: bun run assets:pack --tag assets-YYYYMMDD<suffix> (README-sound-import.md)',
  )
