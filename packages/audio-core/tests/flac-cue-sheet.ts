// SPDX-License-Identifier: Apache-2.0
// The CUESHEET block of a FLAC file, parsed on its own (RFC 9639 section 8.7): readFlac skips
// metadata bodies, so a saved cue sheet is checked here, record by record.

export interface CueTrack {
  number: number
  offset: number
  indexes: { number: number; offset: number }[]
}

/** the cue sheet's tracks, the lead-out last; undefined when the file has none */
export function flacCueSheet(flac: Uint8Array): { leadIn: number; tracks: CueTrack[] } | undefined {
  const view = new DataView(flac.buffer, flac.byteOffset, flac.byteLength)
  if (String.fromCharCode(...flac.subarray(0, 4)) !== 'fLaC') throw new Error('not a FLAC')
  for (let at = 4, last = false; !last;) {
    const size = view.getUint32(at) & 0xffffff
    last = (flac[at]! & 0x80) !== 0
    if ((flac[at]! & 0x7f) === 5)
      return cueSheet(new DataView(flac.buffer, flac.byteOffset + at + 4, size))
    at += 4 + size
  }
  return undefined
}

function cueSheet(body: DataView): { leadIn: number; tracks: CueTrack[] } {
  const tracks: CueTrack[] = []
  let at = 396
  for (let count = body.getUint8(395); count > 0; count--) {
    const track: CueTrack = { number: body.getUint8(at + 8), offset: u64(body, at), indexes: [] }
    const points = body.getUint8(at + 35)
    at += 36
    for (let point = 0; point < points; point++, at += 12)
      track.indexes.push({ number: body.getUint8(at + 8), offset: u64(body, at) })
    tracks.push(track)
  }
  if (at !== body.byteLength) throw new Error(`cue sheet ends at ${at} of ${body.byteLength}`)
  return { leadIn: u64(body, 128), tracks }
}

const u64 = (view: DataView, at: number) => Number(view.getBigUint64(at))
