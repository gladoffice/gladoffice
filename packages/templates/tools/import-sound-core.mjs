// SPDX-License-Identifier: MIT
// The sound import's pure steps (import-sound.mjs; README-sound-import.md).
import { spawnSync } from 'node:child_process'
import { isDeepStrictEqual } from 'node:util'

/** integrated loudness (LUFS) and true peak (dBTP) of an audio file, by ffmpeg's EBU R128 filter */
export function loudness(file) {
  const r = spawnSync(
    'ffmpeg',
    ['-hide_banner', '-nostats', '-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-'],
    { encoding: 'utf8' },
  )
  const summary = r.stderr.slice(r.stderr.lastIndexOf('Summary:'))
  const lufs = /^\s+I:\s+(-?[\d.]+) LUFS/m.exec(summary)
  const peak = /True peak:\s+Peak:\s+(-?[\d.]+|-inf) dBFS/.exec(summary)
  if (!lufs || !peak) throw new Error(`${file}: no loudness (${r.stderr.slice(-200)})`)
  return { lufs: Number(lufs[1]), peak: peak[1] === '-inf' ? -Infinity : Number(peak[1]) }
}

/**
 * `doc` with every id it holds replaced by its order of first appearance (`#0`, `#1`…), and
 * every string equal to one of them (a link, a sync, a target) too: two documents made from
 * one template compare equal whatever ids each was given
 */
export function canonicalIds(doc) {
  const ids = new Map()
  const collect = (v) => {
    if (Array.isArray(v)) v.forEach(collect)
    else if (v && typeof v === 'object')
      for (const [k, x] of Object.entries(v)) {
        if (k === 'id' && typeof x === 'string' && !ids.has(x)) ids.set(x, `#${ids.size}`)
        collect(x)
      }
  }
  collect(doc)
  const map = (v) =>
    typeof v === 'string'
      ? (ids.get(v) ?? v)
      : Array.isArray(v)
        ? v.map(map)
        : v && typeof v === 'object'
          ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, map(x)]))
          : v
  return map(doc)
}

/**
 * The first difference outside the audio between `fresh` (a video made from the template as
 * it is) and `film` (the delivery's video), ids aside; undefined when there is none
 */
export function untouchedProblem(fresh, film) {
  const visible = (d) =>
    canonicalIds({
      width: d.width,
      height: d.height,
      kind: d.kind,
      pages: d.pages,
      film: d.film,
      captions: d.captions,
    })
  let first
  const walk = (path, a, b) => {
    if (first || isDeepStrictEqual(a, b)) return
    if (a && b && typeof a === 'object' && typeof b === 'object')
      for (const k of new Set([...Object.keys(a), ...Object.keys(b)]))
        walk(`${path}.${k}`, a[k], b[k])
    else first = `${path}: ${JSON.stringify(a)?.slice(0, 60)} -> ${JSON.stringify(b)?.slice(0, 60)}`
  }
  walk('film', visible(fresh), visible(film))
  return first
}

/** the LAME VBR qualities tried in order: V2, then V0 for a mix V2 cannot keep (Sound file) */
export const ENCODINGS = ['2', '0']

/**
 * Why an encoding of the master (`master`: {lufs, peak}) cannot be the template's sound
 * file (`mp3`: {lufs, peak, bytes}): loudness off by more than `tolerance` LU, true peak above
 * `maxPeak` dBTP, or over `maxBytes`; empty when it can
 */
export function encodingProblems(master, mp3, { tolerance, maxPeak, maxBytes }) {
  const out = []
  if (Math.abs(master.lufs - mp3.lufs) > tolerance + 1e-9)
    out.push(`${mp3.lufs} LUFS vs master ${master.lufs} (over ${tolerance} LU)`)
  if (mp3.peak > maxPeak) out.push(`true peak ${mp3.peak} dBTP > ${maxPeak}`)
  if (mp3.bytes > maxBytes) out.push(`${mp3.bytes} bytes > ${maxBytes}`)
  return out
}

/** `text` (a template's JSON) with its top-level `audio` block replaced by `audio` */
export function replaceAudio(text, audio) {
  const start = text.indexOf('\n  "audio": [')
  if (start < 0) throw new Error('no top-level "audio" block')
  const end = text.indexOf('\n  ]', start)
  const block = JSON.stringify(audio, null, 2).replace(/\n/g, '\n  ')
  const next = `${text.slice(0, start)}\n  "audio": ${block}${text.slice(end + '\n  ]'.length)}`
  const before = JSON.parse(text)
  const after = JSON.parse(next)
  // nothing but the audio changes
  if (
    !isDeepStrictEqual({ ...after, audio: before.audio }, before) ||
    !isDeepStrictEqual(after.audio, audio)
  )
    throw new Error('replacing the audio block changed more than the audio')
  return next
}

/**
 * The template's one sound-file clip for template `id`, from the delivery's music clip `c`:
 * its name and timing; a volume of 1 is left out (the default)
 */
export function soundClip(id, c) {
  const clip = {
    id: 'score',
    track: 'music',
    src: `asset:${id}.mp3`,
    name: c.name,
    start: c.start,
    duration: c.duration,
  }
  for (const k of ['offset', 'volume', 'fadeIn', 'fadeOut', 'loop'])
    if (c[k] !== undefined && !(k === 'volume' && c[k] === 1)) clip[k] = c[k]
  return clip
}
