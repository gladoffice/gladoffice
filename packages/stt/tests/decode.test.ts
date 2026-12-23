// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { applyRules, decodeWindow } from '../src/decode'
import type { WhisperModel } from '../src/model'
import { specials, tokenizer } from '../src/tokenizer'

const VOCAB = 51865
const s = specials(VOCAB)
const tok = tokenizer(
  Array.from({ length: 256 }, (_, b) => Uint8Array.of(b)),
  VOCAB,
)
const A = 'a'.charCodeAt(0)
const B = 'b'.charCodeAt(0)

/** a model that wants to say `script`, one token per step after the start sequence */
function scripted(script: number[], { noSpeech = -10, flat = false } = {}): WhisperModel {
  const logits = (want: number | undefined) => {
    const out = new Float32Array(VOCAB).fill(flat ? 0 : -5)
    if (!flat && want !== undefined) out[want] = 10
    return out
  }
  return {
    config: {
      n_mels: 80,
      n_vocab: VOCAB,
      n_text_ctx: 448,
      n_text_layer: 1,
      n_text_state: 4,
      alignment_heads: 1,
    },
    encode: async () => ({}),
    async decode(tokens, cache) {
      const step = cache === null ? 0 : (cache as number) + 1
      if (tokens.at(-1) === s.sot && cache === null) {
        const out = logits(undefined)
        out[s.noSpeech] = noSpeech
        return { logits: out, cache: -1, alignment: new Float32Array(0) }
      }
      return { logits: logits(script[step]), cache: step, alignment: new Float32Array(0) }
    },
  }
}

const request = (compression = async () => 1) => ({
  language: s.firstLanguage,
  task: s.transcribe,
  compression,
})

describe('decode', () => {
  it('greedy decoding with timestamp rules makes segments', async () => {
    const t = (ms: number) => s.timestampBegin + ms / 20
    const model = scripted([t(0), A, B, t(500), t(500), B, t(1000), s.eot])
    const result = await decodeWindow(model, {}, tok, new Set(), request(), 2000)
    expect(result.silent).toBe(false)
    expect(result.segments.map((x) => [x.start, x.end, tok.decode(x.tokens)])).toEqual([
      [0, 500, 'ab'],
      [500, 1000, 'b'],
    ])
  })

  it('a window ending in a timestamp pair goes on from that time', async () => {
    const t = (ms: number) => s.timestampBegin + ms / 20
    const ended = await decodeWindow(
      scripted([t(0), A, t(500), s.eot]),
      {},
      tok,
      new Set(),
      request(),
      2000,
    )
    expect(ended.resume).toBeUndefined()
    const model = scripted([t(0), A, t(500), t(500), s.eot])
    const result = await decodeWindow(model, {}, tok, new Set(), request(), 2000)
    expect(result.segments.map((x) => [x.start, x.end])).toEqual([[0, 500]])
    expect(result.resume).toBe(500)
  })

  it('drops a window with no speech', async () => {
    const model = scripted([], { noSpeech: 20, flat: true })
    const result = await decodeWindow(model, {}, tok, new Set(), request(), 2000)
    expect(result).toEqual({ segments: [], silent: true })
  })

  it('retries a repeating window with temperature', async () => {
    const t = (ms: number) => s.timestampBegin + ms / 20
    const model = scripted([t(0), A, A, A, t(400), s.eot])
    const ratios = [3, 1]
    let calls = 0
    const result = await decodeWindow(
      model,
      {},
      tok,
      new Set(),
      request(async () => ratios[calls++] ?? 1),
      2000,
    )
    expect(calls).toBe(2)
    expect(result.segments).toHaveLength(1)
  })

  it('the first token is a timestamp within the first second', () => {
    const logits = new Float32Array(VOCAB)
    logits[A] = 50
    logits[s.timestampBegin + 60] = 40
    logits[s.timestampBegin + 10] = 1
    applyRules(logits, [], tok, new Set())
    expect(logits[A]).toBe(-Infinity)
    expect(logits[s.timestampBegin + 60]).toBe(-Infinity)
    expect(logits[s.timestampBegin + 10]).toBe(1)
  })
})
