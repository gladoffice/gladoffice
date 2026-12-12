// SPDX-License-Identifier: Apache-2.0
// A FLAC's metadata blocks and its CUESHEET, read on their own (RFC 9639 sections 8.1 and 8.7):
// readFlac skips metadata bodies, so a saved cue sheet is checked here, record by record.

interface CueTrack {
  number: number
  offset: number
  indexes: { number: number; offset: number }[]
}

export function flacBlocksOf(flac: Uint8Array): [type: number, body: Uint8Array][] {
  const blocks: [number, Uint8Array][] = []
  for (let at = 4, last = false; !last;) {
    const size = (flac[at + 1]! << 16) | (flac[at + 2]! << 8) | flac[at + 3]!
    blocks.push([flac[at]! & 0x7f, flac.slice(at + 4, at + 4 + size)])
    last = (flac[at]! & 0x80) !== 0
    at += 4 + size
  }
  return blocks
}

export function flacCueSheet(flac: Uint8Array): { leadIn: number; tracks: CueTrack[] } | undefined {
  const cue = flacBlocksOf(flac).find(([type]) => type === 5)?.[1]
  return cue && cueSheet(new DataView(cue.buffer, cue.byteOffset, cue.byteLength))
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
