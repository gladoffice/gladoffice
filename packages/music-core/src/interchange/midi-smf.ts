// SPDX-License-Identifier: Apache-2.0
/** SMF byte framing; event times are absolute PPQ ticks. */
export interface MidiEvent {
  at: number
  track: number
  status: number
  meta?: number
  data: Uint8Array
}
export interface MidiFile {
  ppq: number
  events: MidiEvent[]
  names: string[]
  ends: number[]
}

class Reader {
  at = 0
  constructor(readonly bytes: Uint8Array) {}
  take(n: number): Uint8Array {
    if (this.at + n > this.bytes.length)
      throw new Error('MIDI file is truncated; export the complete file again.')
    const result = this.bytes.subarray(this.at, this.at + n)
    this.at += n
    return result
  }
  uint(n: number): number {
    return this.take(n).reduce((value, byte) => value * 256 + byte, 0)
  }
  vlq(): number {
    let value = 0
    for (let i = 0; i < 4; i++) {
      const byte = this.uint(1)
      value = value * 128 + (byte & 127)
      if (!(byte & 128)) return value
    }
    throw new Error('MIDI variable-length quantity exceeds four bytes; re-export the file as SMF.')
  }
  tag(): string {
    return String.fromCharCode(...this.take(4))
  }
}

export function readMidi(bytes: Uint8Array): MidiFile {
  const reader = new Reader(bytes)
  if (reader.tag() !== 'MThd')
    throw new Error('MIDI header MThd is missing; choose a Standard MIDI File.')
  const length = reader.uint(4)
  if (length < 6) throw new Error('MIDI header is too short; re-export the file as SMF.')
  const header = new Reader(reader.take(length))
  const format = header.uint(2),
    count = header.uint(2),
    ppq = header.uint(2)
  if (format === 2)
    throw new Error('MIDI type 2 has independent sequences; export as type 0 or 1 instead.')
  if (format !== 0 && format !== 1)
    throw new Error('Unsupported MIDI type; export as type 0 or 1 instead.')
  if ((format === 0 && count !== 1) || count === 0)
    throw new Error('MIDI track count is invalid for this file type; re-export as SMF.')
  if (ppq & 0x8000)
    throw new Error('MIDI SMPTE division is unsupported; export with PPQ timing instead.')
  if (!ppq) throw new Error('MIDI PPQ division must be positive; re-export with PPQ timing.')
  const events: MidiEvent[] = [],
    names: string[] = [],
    ends: number[] = []
  for (let track = 0; track < count; track++) {
    if (reader.tag() !== 'MTrk')
      throw new Error('MIDI track header MTrk is missing; re-export as SMF.')
    const part = new Reader(reader.take(reader.uint(4)))
    let at = 0,
      running = 0,
      ended = false
    names.push('')
    while (part.at < part.bytes.length) {
      at += part.vlq()
      let status = part.uint(1)
      if (status < 0x80) {
        if (!running)
          throw new Error('MIDI running status has no preceding channel message; re-export as SMF.')
        part.at--
        status = running
      }
      let data: Uint8Array, meta: number | undefined
      if (status === 255) {
        running = 0
        meta = part.uint(1)
        data = part.take(part.vlq())
        const expected = new Map([
          [0x51, 3],
          [0x58, 4],
          [0x59, 2],
          [0x2f, 0],
        ]).get(meta)
        if (expected !== undefined && data.length !== expected)
          throw new Error('MIDI meta event has an invalid length; re-export as SMF.')
        if (meta === 3 && !names[track]) names[track] = new TextDecoder().decode(data)
      } else if (status === 0xf0 || status === 0xf7) {
        running = 0
        data = part.take(part.vlq())
      } else if (status >= 0x80 && status < 0xf0) {
        running = status
        data = part.take((status & 0xe0) === 0xc0 ? 1 : 2)
        if (data.some((b) => b > 127))
          throw new Error('MIDI channel message has an invalid data byte; re-export as SMF.')
      } else throw new Error('MIDI contains an unsupported system status; re-export as SMF.')
      events.push({ at, track, status, ...(meta !== undefined ? { meta } : {}), data })
      if (meta === 0x2f) {
        ended = true
        break
      }
    }
    if (!ended)
      throw new Error('MIDI track has no end-of-track event; re-export the complete file.')
    ends.push(at)
  }
  return { ppq, events: events.sort((a, b) => a.at - b.at || a.track - b.track), names, ends }
}

export interface WireEvent {
  at: number
  data: number[]
  order: number
}
export const uintBytes = (value: number, length: number): number[] =>
  Array.from({ length }, (_, i) => Math.floor(value / 256 ** (length - i - 1)) % 256)
function vlq(value: number): number[] {
  if (!Number.isInteger(value) || value < 0 || value > 0x0fffffff)
    throw new Error(
      'MIDI event gap exceeds the SMF limit; shorten the silent passage before exporting.',
    )
  const out = [value & 127]
  while ((value = Math.floor(value / 128))) out.unshift((value & 127) | 128)
  return out
}
export const midiText = (text: string): number[] => [...new TextEncoder().encode(text)]
export const midiMeta = (type: number, data: number[]): number[] => [
  255,
  type,
  ...vlq(data.length),
  ...data,
]
export function writeMidi(tracks: WireEvent[][], end: number): Uint8Array {
  if (tracks.length > 65535)
    throw new Error('MIDI supports at most 65535 tracks; reduce the track count before exporting.')
  const out = [...midiText('MThd'), 0, 0, 0, 6, 0, 1, ...uintBytes(tracks.length, 2), 1, 224]
  for (const events of tracks) {
    events.sort((a, b) => a.at - b.at || a.order - b.order)
    const stop = Math.max(end, events.at(-1)?.at ?? 0)
    const bytes: number[] = []
    let at = 0
    for (const event of [...events, { at: stop, data: midiMeta(47, []), order: 9 }]) {
      bytes.push(...vlq(event.at - at))
      for (const byte of event.data) bytes.push(byte)
      at = event.at
    }
    out.push(...midiText('MTrk'), ...uintBytes(bytes.length, 4))
    for (const byte of bytes) out.push(byte)
  }
  return Uint8Array.from(out)
}
