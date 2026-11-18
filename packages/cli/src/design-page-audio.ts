// SPDX-License-Identifier: Apache-2.0
// Sound files the CLI cannot decode in Node (docs/spec/audio.md, CLI and MCP): the Audio
// editor's own `decodeAudio` (the browser's decoder at the header's rate, the MP3 gapless
// trim) on the CLI's design page. formats/audio-decode.ts hands the file in with
// `gladofficeAudioIn` in base64 pieces, runs `gladofficeDecodeAudio` and reads the samples
// back as the headless export's kept file (design-page-export.ts): every channel's float32
// samples, one channel after the other.
import { decodeAudio, decodeFailure } from '@gladoffice/audio/decode'
import { fromBase64 } from '@gladoffice/platform/base64'
import { keepExport, startExport } from './design-page-export'

let input: Uint8Array[] = []

/** Adds a base64 piece of the file; `null` starts a new file. */
function audioIn(piece: string | null): number {
  if (piece === null) input = []
  else input.push(fromBase64(piece))
  return input.length
}

/** Decodes the file handed in; its layout, the samples kept for the CLI to read. */
async function decodeIn(): Promise<
  | {
      bytes: number
      sampleRate: number
      channels: number
      frames: number
      bits: 16 | 24
      codec?: string
    }
  | { failure: 'cannotDecode' | 'damaged'; message: string }
> {
  const file = new Uint8Array(input.reduce((n, piece) => n + piece.length, 0))
  input.reduce((at, piece) => (file.set(piece, at), at + piece.length), 0)
  input = []
  startExport()
  try {
    const decoded = await decodeAudio(file)
    const frames = decoded.channels[0]?.length ?? 0
    const samples = new Float32Array(frames * decoded.channels.length)
    decoded.channels.forEach((channel, c) => samples.set(channel, c * frames))
    return {
      bytes: keepExport(new Uint8Array(samples.buffer)),
      sampleRate: decoded.sampleRate,
      channels: decoded.channels.length,
      frames,
      bits: decoded.bits,
      ...(decoded.codec ? { codec: decoded.codec } : {}),
    }
  } catch (err) {
    return {
      failure: decodeFailure(file),
      message: err instanceof Error ? err.message : String(err),
    }
  }
}

Object.assign(globalThis, { gladofficeAudioIn: audioIn, gladofficeDecodeAudio: decodeIn })
