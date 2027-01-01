// SPDX-License-Identifier: Apache-2.0
// Whisper on the desktop app's ONNX Runtime (docs/spec/stt.md, 6): the caches it keeps there, on
// a stand-in, and the text of the built addon against onnxruntime-web's. The second runs with
// the addon in GLADOFFICE_ADDON, ONNX Runtime in GLADOFFICE_NATIVE_RESOURCES/onnxruntime/ and
// speech (a mono 16 kHz WAV) in GLADOFFICE_STT_SPEECH; GLADOFFICE_STT_PROVIDER names another
// provider than the processor. It reads base, which both runtimes hold.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { readWav } from '@gladoffice/audio-core/wav'
import { nativeOrt } from '@gladoffice/heavy-files/ort'
import { describe, expect, it } from 'vitest'
import { toSpeechRate } from '../src/audio'
import { nativeWhisper } from '../src/native'
import { openStt } from '../src/opened'
import { transcribeOpened } from '../src/transcribe'

type Invoke = Parameters<typeof nativeOrt>[0]
const json = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))

function frame(meta: object, bytes: Uint8Array): Uint8Array {
  const head = json(meta)
  const out = new Uint8Array(4 + head.length + bytes.length)
  new DataView(out.buffer).setUint32(0, head.length, true)
  out.set(head, 4)
  out.set(bytes, 4 + head.length)
  return out
}

/** sessions whose cache is the list of tokens read so far, answered as the logits */
function standIn() {
  type Input = { name: string; offset: number; length: number; kept?: { name: string } }
  type Meta = { inputs: Input[]; outputs?: string[]; keep?: Record<string, string> }
  const kept = new Map<string, number[]>()
  const sent: number[] = []
  let sessions = 0
  const invoke: Invoke = async (cmd, body, meta) => {
    if (cmd === 'native_onnx_load')
      return json({ session: ++sessions, provider: 'cpu', inputs: [], outputs: [] })
    sent.push(body.byteLength)
    const { inputs, outputs = [], keep = {} } = meta as Meta
    const past = inputs.find((i) => i.name === 'self_k')?.kept
    const tokens = inputs.find((i) => i.name === 'tokens')
    const at = tokens && body.slice(tokens.offset, tokens.offset + tokens.length)
    const now = [
      ...(past ? kept.get(past.name)! : []),
      ...(at ? Array.from(new BigInt64Array(at.buffer), Number) : []),
    ]
    for (const name of Object.values(keep)) kept.set(name, now)
    const bytes = new Uint8Array(Float32Array.from(now).buffer)
    const output = { dtype: 'float32', dims: [now.length], offset: 0, length: bytes.length }
    return frame({ outputs: outputs.map((name) => ({ name, ...output })) }, bytes)
  }
  return { invoke, kept, sent }
}

const config = {
  n_mels: 80,
  n_vocab: 51865,
  n_text_ctx: 448,
  n_text_layer: 6,
  n_text_state: 512,
  alignment_heads: 8,
}

it('the caches stay in the app: each sampling starts from the same one, and a long text keeps no more', async () => {
  const { invoke, kept, sent } = standIn()
  const native = nativeOrt(invoke, ['cpu'])
  const open = () => native.InferenceSession.create(new Uint8Array(1))
  const model = nativeWhisper(native, await open(), await open(), config)
  const encoded = await model.encode(new Float32Array(80 * 3000))
  sent.length = 0
  const first = await model.decode([1, 2], null, encoded)
  const start = await model.decode([3, 4], first.cache, encoded)
  const say = async (tokens: number[]) => {
    let step = start
    for (const token of tokens) step = await model.decode([token], step.cache, encoded)
    return [...step.logits]
  }
  expect(await say([5, 6, 7])).toEqual([1, 2, 3, 4, 5, 6, 7])
  expect(await say([8, 9])).toEqual([1, 2, 3, 4, 8, 9])
  expect([...(await model.align([1, 5], encoded))]).toEqual([1, 5])
  // the window's sound under two names, three caches of two values each
  expect(kept.size).toBe(8)
  // only the tokens crossed, 8 bytes each
  expect(Math.max(...sent)).toBe(16)
})

const { GLADOFFICE_ADDON, GLADOFFICE_NATIVE_RESOURCES, GLADOFFICE_STT_SPEECH } = process.env
const files = fileURLToPath(new URL('../files/', import.meta.url))
const ready =
  GLADOFFICE_ADDON &&
  GLADOFFICE_NATIVE_RESOURCES &&
  GLADOFFICE_STT_SPEECH &&
  existsSync(join(files, 'base/encoder.onnx.gz'))

describe.skipIf(!ready)('the built addon', () => {
  it('gives the text and times of the page’s runtime', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'native-stt-'))
    try {
      const module = { exports: {} as Record<string, unknown> }
      process.dlopen(module, GLADOFFICE_ADDON!)
      const start = module.exports.startCompute as (folders: unknown, emit: () => void) => void
      const resources = [GLADOFFICE_NATIVE_RESOURCES]
      start({ config: folder, data: folder, cache: folder, resources }, () => {})
      const commands = module.exports as Record<
        string,
        (meta: unknown, body: Uint8Array) => Promise<ArrayBuffer>
      >
      const invoke: Invoke = async (cmd, bytes, meta) =>
        new Uint8Array(await commands[cmd]!(meta ?? null, bytes))
      const ort = await import('onnxruntime-web')
      ort.env.logLevel = 'error'
      ort.env.wasm.numThreads = 2
      const read = async (name: string) => gunzipSync(readFileSync(join(files, `${name}.gz`)))
      const wav = readWav(new Uint8Array(readFileSync(GLADOFFICE_STT_SPEECH!)), () => {})
      const audio = toSpeechRate(wav.channels, wav.sampleRate)
      const provider = process.env.GLADOFFICE_STT_PROVIDER ?? 'cpu'
      const native = await openStt(ort, 'base', read, {}, nativeOrt(invoke, [provider]))
      expect(native.native?.provider).toBe(provider)
      const here = await transcribeOpened(native, { audio })
      await native.native!.close()
      const web = await transcribeOpened(await openStt(ort, 'base', read), { audio })
      expect(web.segments.length).toBeGreaterThan(0)
      const lines = (t: typeof web) => t.segments.map((s) => `${s.start}-${s.end} ${s.text}`)
      expect(lines(here)).toEqual(lines(web))
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  }, 300_000)
})
