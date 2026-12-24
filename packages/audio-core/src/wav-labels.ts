// SPDX-License-Identifier: Apache-2.0
/**
 * Labels in a WAV file (docs/spec/audio.md, More effects › Labels): the RIFF `cue ` chunk
 * holds each label's frame, and a `LIST` chunk of type `adtl` its text (`labl`) and, for a
 * range, its length (`ltxt`, purpose `rgn `), as sound editors that keep markers in a WAV
 * write them. Reading takes any cue point; one without a text gets "Marker n".
 */
import { cut } from '@gladoffice/gladformat/metadata'
import type { Label } from './model'
import { LIMITS } from './project-fields'

const tag = (bytes: Uint8Array, at: number) => String.fromCharCode(...bytes.subarray(at, at + 4))
const utf8 = new TextDecoder('utf-8', { fatal: true })
/** a label's text: older sound editors write one byte a letter */
const decode = (bytes: Uint8Array) => {
  try {
    return utf8.decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

/** the labels a WAV file holds, in time order; none when it has no cue points */
export function readWavLabels(bytes: Uint8Array): Label[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const points = new Map<number, number>()
  const texts = new Map<number, string>()
  const lengths = new Map<number, number>()
  const walk = (from: number, to: number, inList: boolean) => {
    for (let at = from; at + 8 <= to;) {
      const id = tag(bytes, at)
      const size = view.getUint32(at + 4, true)
      const body = at + 8
      const end = Math.min(to, body + size)
      if (id === 'cue ' && end - body >= 4) {
        const count = view.getUint32(body, true)
        for (let i = 0; i < count && body + 4 + (i + 1) * 24 <= end; i++) {
          const p = body + 4 + i * 24
          points.set(view.getUint32(p, true), view.getUint32(p + 20, true))
        }
      } else if (id === 'LIST' && end - body >= 4 && tag(bytes, body) === 'adtl') {
        walk(body + 4, end, true)
      } else if (inList && (id === 'labl' || id === 'note') && end - body >= 4) {
        const name = view.getUint32(body, true)
        const raw = bytes.subarray(body + 4, end)
        const zero = raw.indexOf(0)
        if (id === 'labl' || !texts.has(name))
          texts.set(name, decode(zero < 0 ? raw : raw.subarray(0, zero)))
      } else if (inList && id === 'ltxt' && end - body >= 8) {
        lengths.set(view.getUint32(body, true), view.getUint32(body + 4, true))
      }
      at = body + size + (size % 2)
    }
  }
  if (bytes.length >= 12 && tag(bytes, 0) === 'RIFF' && tag(bytes, 8) === 'WAVE')
    walk(12, bytes.length, false)
  const labels = [...points]
    .sort(([a, x], [b, y]) => x - y || a - b)
    .map(([name, frame], i) => ({
      id: `l${i + 1}`,
      at: frame,
      end: frame + (lengths.get(name) ?? 0),
      text: cut(texts.get(name) ?? '', LIMITS.text) || `Marker ${i + 1}`,
    }))
  return labels
}

const encoder = new TextEncoder()

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

/** the WAV file with its labels added as `cue ` and `LIST`/`adtl` chunks after its own */
export function withWavLabels(wav: Uint8Array, labels: readonly Label[]): Uint8Array {
  if (!labels.length) return wav
  const chunk = (id: string, body: Uint8Array) => {
    const out = new Uint8Array(8 + body.length + (body.length % 2))
    out.set(encoder.encode(id), 0)
    new DataView(out.buffer).setUint32(4, body.length, true)
    out.set(body, 8)
    return out
  }
  const cue = new Uint8Array(4 + 24 * labels.length)
  const cueView = new DataView(cue.buffer)
  cueView.setUint32(0, labels.length, true)
  const adtl: Uint8Array[] = [encoder.encode('adtl')]
  labels.forEach((label, i) => {
    const name = i + 1
    const p = 4 + i * 24
    cueView.setUint32(p, name, true)
    cueView.setUint32(p + 4, label.at, true)
    cue.set(encoder.encode('data'), p + 8)
    cueView.setUint32(p + 20, label.at, true)
    const text = encoder.encode(label.text)
    const labl = new Uint8Array(4 + text.length + 1)
    new DataView(labl.buffer).setUint32(0, name, true)
    labl.set(text, 4)
    adtl.push(chunk('labl', labl))
    if (label.end > label.at) {
      const ltxt = new Uint8Array(20)
      const v = new DataView(ltxt.buffer)
      v.setUint32(0, name, true)
      v.setUint32(4, label.end - label.at, true)
      ltxt.set(encoder.encode('rgn '), 8)
      adtl.push(chunk('ltxt', ltxt))
    }
  })
  const out = concat([wav, chunk('cue ', cue), chunk('LIST', concat(adtl))])
  new DataView(out.buffer).setUint32(4, out.length - 8, true)
  return out
}
