// SPDX-License-Identifier: Apache-2.0
/**
 * The gate (docs/spec/audio.md, AI › Length, gaps and the loudness ceiling): digital
 * silence on a track's [from, to) frames, a cosine fall over the `fall` frames before it
 * and a cosine rise over the `rise` frames after it. The length stays.
 */
import type { AudioDoc } from './model'

/** the frames [a, b) of the track scaled by `curve(i)`, i counted from a */
function shaped(doc: AudioDoc, id: string, a: number, b: number, curve: (i: number) => number) {
  if (b <= a) return
  const channels = doc.renderTrack(id, a, b)
  for (const c of channels) for (let i = 0; i < c.length; i++) c[i]! *= curve(i)
  doc.replace(id, a, b, channels)
}

/** gate [from, to) on one track (frames); a track that ends before `from` is left alone */
export function gateTrack(
  doc: AudioDoc,
  id: string,
  from: number,
  to: number,
  fall: number,
  rise: number,
): boolean {
  const end = doc.trackEnd(id)
  if (from >= end) return false
  const stop = Math.min(to, end)
  const start = Math.max(0, from - fall)
  // the fall: 1 at from - fall, 0 at from
  shaped(
    doc,
    id,
    start,
    from,
    (i) => 0.5 * (1 + Math.cos((Math.PI * (start + i - from + fall)) / fall)),
  )
  doc.silence(id, from, stop)
  // the rise: 0 at to, back to 1 at to + rise
  shaped(
    doc,
    id,
    stop,
    Math.min(end, stop + rise),
    (i) => 0.5 * (1 - Math.cos((Math.PI * i) / rise)),
  )
  return true
}
