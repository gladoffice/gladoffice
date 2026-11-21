#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Imports re-scored video templates' sound (template-semantics.md, Sound and captions, Sound
 * file): each delivery folder holds `master.wav` (the mastered mix) and a `.glad` made from
 * the template (its `template` names the template id; its one music clip gives the clip's
 * name and timing). For each folder: the mix is encoded as the spec says (LAME VBR V2,
 * 44.1 kHz), its integrated loudness must stay within `--tolerance` LU of the master, and the
 * file is written to `assets/img/<id>.mp3`; the template's `audio` is replaced by the one
 * clip `asset:<id>.mp3` (only that block of the JSON changes: visuals, texts and ids stay as
 * they are). Then the sound checks run, and the template's stale translations must not grow.
 * Pack the new files after a review: `bun run assets:pack` (README-sound-import.md).
 *
 *   node tools/import-sound.mjs <delivery dir> [--only <folder,…>] [--tolerance 0.1] [--dry]
 *
 * `<delivery dir>` holds one folder per template (any folder with a .glad and master.wav).
 * Exit 1 when any template fails; the others are still imported.
 */
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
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
import { loudness, replaceAudio, soundClip } from './import-sound-core.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const TEMPLATES = join(root, 'templates')
const PICTURES = join(root, 'assets', 'img')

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
const dry = args.includes('--dry')

const folders = readdirSync(delivery)
  .filter((f) => statSync(join(delivery, f)).isDirectory())
  .filter((f) => !only.length || only.includes(f))
  .sort()
const catalog = loadCatalog()
const work = mkdtempSync(join(tmpdir(), 'import-sound-'))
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
    const mp3 = join(work, `${id}.mp3`)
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
        '2',
        '-ar',
        '44100',
        mp3,
      ],
      {
        encoding: 'utf8',
      },
    )
    if (enc.status !== 0) throw new Error(`ffmpeg: ${enc.stderr}`)
    const [master, encoded] = [loudness(wav), loudness(mp3)]
    const bytes = statSync(mp3).size
    if (Math.abs(master - encoded) > tolerance + 1e-9)
      throw new Error(`MP3 ${encoded} LUFS vs master ${master} (over ${tolerance} LU)`)
    if (bytes > ASSET_LIMITS.soundBytes)
      throw new Error(`MP3 ${bytes} bytes > ${ASSET_LIMITS.soundBytes}`)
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
    if (problems.length) throw new Error(problems.join('; '))
    if (!dry) {
      copyFileUnshared(mp3, join(PICTURES, `${id}.mp3`))
      writeFileSync(file, next)
    }
    console.log(
      `${dry ? 'checked' : 'imported'} ${folder} -> ${id}: ${(bytes / 1000).toFixed(0)} KB, ${encoded} LUFS (master ${master}), ${c.duration} ms, replaced ${JSON.parse(text).audio?.length ?? 0} clip(s)`,
    )
  } catch (err) {
    failed++
    console.error(`FAIL ${folder}: ${err instanceof Error ? err.message : err}`)
  }
}
if (failed) process.exit(1)
if (!dry)
  console.log(
    'Review, then: bun run assets:pack --tag assets-YYYYMMDD<suffix> (README-sound-import.md)',
  )
