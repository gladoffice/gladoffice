// SPDX-License-Identifier: Apache-2.0
// Browser side of the WASM check: the same onnxruntime-web build as packages/cutout
// (ort.wasm.min.mjs + ort-wasm-simd-threaded.wasm), wasm execution provider only.
import * as ort from '/ort/ort.wasm.min.mjs'

ort.env.wasm.wasmPaths = '/ort/'
ort.env.wasm.numThreads = Math.min(8, navigator.hardwareConcurrency || 4)
ort.env.wasm.proxy = false

function toB64(f32) {
  const u8 = new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength)
  let s = ''
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000))
  return btoa(s)
}

window.runModel = async ({ url, jobs }) => {
  const t0 = performance.now()
  const buf = await (await fetch(url)).arrayBuffer()
  const t1 = performance.now()
  const sess = await ort.InferenceSession.create(buf, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' })
  const t2 = performance.now()
  const out = []
  for (const j of jobs) {
    const feeds = {
      input_ids: new ort.Tensor('int64', BigInt64Array.from(j.ids.map(BigInt)), [1, j.ids.length]),
      style: new ort.Tensor('float32', Float32Array.from(j.style), [1, 256]),
      speed: new ort.Tensor('float32', Float32Array.from([1]), [1]),
    }
    const s = performance.now()
    const r = await sess.run(feeds)
    const ms = performance.now() - s
    const wav = r.waveform.data
    out.push({ key: j.key, ms, samples: wav.length, duration: Array.from(r.duration.data, Number), b64: j.save ? toB64(wav) : null })
  }
  const res = {
    threads: ort.env.wasm.numThreads,
    coi: crossOriginIsolated,
    fetchMs: t1 - t0,
    bytes: buf.byteLength,
    createMs: t2 - t1,
    inputs: sess.inputNames,
    outputs: sess.outputNames,
    out,
  }
  await sess.release()
  return res
}
window.ready = true
