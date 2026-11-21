// SPDX-License-Identifier: MIT
// The sound import's pure steps (import-sound.mjs; README-sound-import.md).
import { spawnSync } from 'node:child_process'
import { isDeepStrictEqual } from 'node:util'

/** integrated loudness (LUFS) of an audio file, by ffmpeg's EBU R128 filter */
export function loudness(file) {
  const r = spawnSync(
    'ffmpeg',
    ['-hide_banner', '-nostats', '-i', file, '-af', 'ebur128', '-f', 'null', '-'],
    {
      encoding: 'utf8',
    },
  )
  const m = [...r.stderr.matchAll(/^\s+I:\s+(-?[\d.]+) LUFS/gm)].at(-1)
  if (!m) throw new Error(`${file}: no loudness (${r.stderr.slice(-200)})`)
  return Number(m[1])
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
