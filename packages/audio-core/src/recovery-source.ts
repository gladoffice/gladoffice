// SPDX-License-Identifier: Apache-2.0
/**
 * What a WAV recovery copy keeps of the sound file it is a copy of (docs/spec/audio.md,
 * Recovery): the start of that file, up to its sound, and the document's Info, in one private
 * RIFF chunk at the end. A WAV has no place for an ID3 frame or a cover, so without it a Save
 * after a restore would write the file without them. DOM-free.
 */
import { cleanProjectMeta, type ProjectMeta } from './project-meta'
import { ascii, concat } from './tags'

const CHUNK = 'gSrc'
/** enough of an MP3's sound for its bitrate (sniff.ts, mp3Kbps: the first two frames) */
const MP3_FRAMES = 4096

export interface RecoverySource {
  /** the file's start: every tag and metadata block, no sound to speak of */
  head: Uint8Array
  meta: ProjectMeta
  /** the sound was moved in time since the file was read (`AudioDoc.moved`) */
  moved: boolean
}

/** the start of a FLAC, Ogg or MP3 whose tags read (tags-file.ts), up to its sound */
function headOf(b: Uint8Array): Uint8Array {
  const kind = ascii(b, 0)
  let at = 0
  if (kind === 'fLaC') {
    at = 4
    for (let last = false; !last && at + 4 <= b.length;) {
      last = (b[at]! & 0x80) !== 0
      at += 4 + ((b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!)
    }
  } else if (kind === 'OggS') {
    // the first page is the codec's header alone; the comment packet ends on the page with a
    // lacing value under 255
    for (let page = 0, ended = false; !ended && at + 27 <= b.length; page++) {
      const lacing = b.subarray(at + 27, at + 27 + b[at + 26]!)
      ended = page > 0 && lacing.some((n) => n < 255)
      at += 27 + lacing.length + lacing.reduce((sum, n) => sum + n, 0)
    }
  } else {
    if (kind.startsWith('ID3'))
      at = 10 + ((b[6]! << 21) | (b[7]! << 14) | (b[8]! << 7) | b[9]!) + (b[5]! & 0x10 ? 10 : 0)
    at += MP3_FRAMES
  }
  return b.slice(0, at)
}

const le32 = (n: number) => new Uint8Array(Uint32Array.of(n).buffer)

/** `wav` with its RIFF size right again */
function sized(wav: Uint8Array): Uint8Array {
  new DataView(wav.buffer, wav.byteOffset).setUint32(4, wav.length - 8, true)
  return wav
}

/** The recovery copy `wav` with what `source`, the file it is a copy of, holds beside its sound. */
export function withRecoverySource(
  wav: Uint8Array,
  source: Uint8Array,
  meta: ProjectMeta,
  moved = false,
): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(moved ? { ...meta, moved } : meta))
  const body = concat([le32(json.length), json, headOf(source)])
  const even = (b: Uint8Array) => (b.length % 2 ? [b, new Uint8Array(1)] : [b])
  return sized(
    concat([...even(wav), new TextEncoder().encode(CHUNK), le32(body.length), ...even(body)]),
  )
}

/** The kept part of a recovery copy and the plain WAV without it, or undefined for any other file. */
export function recoverySource(b: Uint8Array): (RecoverySource & { wav: Uint8Array }) | undefined {
  if (ascii(b, 0) !== 'RIFF') return undefined
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  for (let at = 12; at + 12 <= b.length;) {
    const size = view.getUint32(at + 4, true)
    if (ascii(b, at) === CHUNK) {
      const from = at + 12
      const json = from + view.getUint32(at + 8, true)
      const kept = JSON.parse(new TextDecoder().decode(b.subarray(from, json)))
      return {
        wav: sized(b.slice(0, at)),
        meta: cleanProjectMeta(kept),
        moved: kept.moved === true,
        head: b.slice(json, at + 8 + size),
      }
    }
    at += 8 + size + (size & 1)
  }
  return undefined
}
