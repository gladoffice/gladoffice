// SPDX-License-Identifier: Apache-2.0
/**
 * The gate (docs/spec/audio.md, AI › Length, gaps and the loudness ceiling): digital
 * silence on a track's [from, to) frames, a cosine fall over the `fall` frames before it
 * and a cosine rise over the `rise` frames after it. The length stays. With `setLength`, loaded
 * with the batch that has one of them (the editor's first open carries neither).
 */
import { OpError } from '@gladoffice/platform/op-catalog'
import type { AudioDoc } from './model'
import type { AudioOp, FilmHelpers } from './ops'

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

const seconds = (frames: number, rate: number) => Math.round((frames / rate) * 1000) / 1000
const span = (a: number, b: number, rate: number) => `${seconds(a, rate)}–${seconds(b, rate)} s`

/** `gate` and `setLength` (loaded with the batch that has one); the op's record */
export function applyLengthOp(state: { doc: AudioDoc }, op: AudioOp, h: FilmHelpers): string {
  const { doc } = state
  const rate = doc.sampleRate
  if (op.op === 'setLength') {
    if (!doc.tracks.length)
      throw new OpError('the document has no tracks: addTrack first', 'target_not_found')
    const frames = Math.round((op.seconds as number) * rate)
    const sounding = doc.tracks.filter((t) => t.clips.length)
    for (const t of doc.tracks)
      if (
        t.clips.length ||
        (!sounding.length && t === doc.tracks[0]) ||
        doc.trackEnd(t.id) > frames
      )
        doc.setTrackLength(t.id, frames)
    return `length set to ${seconds(frames, rate)} s`
  }
  const ids = op.track === undefined ? doc.tracks.map((t) => t.id) : [h.trackOf(op)]
  const a = Math.round((op.from as number) * rate)
  const b = Math.round((op.to as number) * rate)
  const end = op.track === undefined ? doc.length : doc.trackEnd(ids[0]!)
  if (a > end + Math.round(rate / 1000) || b <= a)
    throw new OpError(
      b <= a
        ? `to: must be after from (${span(a, b, rate)})`
        : `from: ${op.from as number} s is past the end (${seconds(end, rate)} s)`,
      'out_of_range',
      { valid_range: [0, seconds(end, rate)], usage: h.usageOf(op) },
    )
  const ms = (key: string, fallback: number) =>
    Math.round((((op[key] as number | undefined) ?? fallback) / 1000) * rate)
  const fall = ms('fadeMs', 30)
  const rise = ms('riseMs', 0)
  const gated = ids.filter((id) => gateTrack(doc, id, a, b, fall, rise))
  const where = op.track === undefined ? 'the mix (every track)' : h.nameOf(ids[0]!)
  return `gated ${span(a, Math.min(b, end), rate)} of ${where}${gated.length ? '' : ' (no sound there)'}`
}
