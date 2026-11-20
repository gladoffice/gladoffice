// SPDX-License-Identifier: Apache-2.0
// Synthesize the listening samples and time every variant in onnxruntime-web (WASM) in Chromium.
//
// Usage: node run.mjs <build-dir> <port> <run-name> <variants,comma,separated> [--save]
//          [--plan <file.json: [[lang, n, voice], ...]>] [--out <subfolder of samples/>]
// Serves <build-dir>/model, the repo's node_modules/onnxruntime-web/dist and page.mjs on
// 127.0.0.1:<port> with COOP/COEP (threads need cross-origin isolation), drives one headless
// Chromium through Playwright, writes <build-dir>/wasm-<run-name>.json and, with --save,
// the WAV files to <build-dir>/samples/.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import { execSync } from 'node:child_process'
import { chromium } from 'playwright'

const here = path.dirname(fileURLToPath(import.meta.url))
const [root, portArg, runName, variantsArg] = process.argv.slice(2)
const save = process.argv.includes('--save')
const opt = (k) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : null)
const outDir = path.join(root, 'samples', opt('--out') ?? '')
fs.mkdirSync(outDir, { recursive: true })
fs.mkdirSync(path.join(root, 'wasm-raw'), { recursive: true })
const port = Number(portArg)
const ORT = path.resolve(here, '../../../../node_modules/onnxruntime-web/dist')
const SR = 24000

// Jobs: zh 1-3 x zf_001, zm_010; en 1-3 x af_maple; en-1 x af_sol, bf_vale (the other English
// voices) and zm_010 (no English male voice exists in v1.1-zh; a Chinese male voice reading English
// is included only so the owner can judge that option).
const sentences = JSON.parse(fs.readFileSync(path.join(root, 'jobs/sentences.json'), 'utf8')).filter((s) => s.n > 0)
const plan = opt('--plan') ? JSON.parse(fs.readFileSync(opt('--plan'), 'utf8')) : [
  ...['zf_001', 'zm_010'].flatMap((v) => [1, 2, 3].map((n) => ['zh', n, v])),
  ...[1, 2, 3].map((n) => ['en', n, 'af_maple']),
  ['en', 1, 'af_sol'],
  ['en', 1, 'bf_vale'],
  ['en', 1, 'zm_010'],
]
const voiceCache = new Map()
function style(v, n) {
  if (!voiceCache.has(v)) {
    // v1.1-zh voices, else the Kokoro v1.0 candidates fetched into dl-v10
    const own = path.join(root, 'dl/voices', v + '.bin')
    const b = fs.readFileSync(fs.existsSync(own) ? own : path.join(root, 'dl-v10/voices', v + '.bin'))
    voiceCache.set(v, new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4))
  }
  return Array.from(voiceCache.get(v).subarray(n * 256, n * 256 + 256))
}
function jobsFor(variant) {
  return plan.map(([lang, n, v]) => {
    const s = sentences.find((x) => x.lang === lang && x.n === n)
    const key = `${lang}-${n}-${v}`
    const keepFp32 = key === 'zh-1-zf_001' || key === 'en-1-af_maple'
    return { key, ids: s.ids, style: style(v, s.ids.length - 2), save: save && (variant !== 'fp32' || keepFp32) }
  })
}

// Post-processing for listening: trim silence beyond 150 ms at each end, peak-normalise to -1 dBFS.
function finish(f32) {
  const frame = 240 // 10 ms
  let peak = 0
  for (const v of f32) peak = Math.max(peak, Math.abs(v))
  const thr = peak * 10 ** (-40 / 20)
  const loud = []
  for (let i = 0; i < f32.length; i += frame) {
    let m = 0
    for (let k = i; k < Math.min(i + frame, f32.length); k++) m = Math.max(m, Math.abs(f32[k]))
    if (m >= thr) loud.push(i)
  }
  const pad = Math.round(0.15 * SR)
  const a = Math.max(0, (loud[0] ?? 0) - pad)
  const b = Math.min(f32.length, (loud.at(-1) ?? f32.length) + frame + pad)
  const gain = peak > 0 ? 10 ** (-1 / 20) / peak : 1
  const pcm = Buffer.alloc((b - a) * 2)
  for (let i = a; i < b; i++) pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, f32[i] * gain)) * 32767), (i - a) * 2)
  return { pcm, trimmedLeadMs: (a / SR) * 1000, trimmedTailMs: ((f32.length - b) / SR) * 1000, rawPeak: peak, gainDb: 20 * Math.log10(gain) }
}
function writeWav(file, pcm) {
  const h = Buffer.alloc(44)
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8)
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(SR, 24)
  h.writeUInt32LE(SR * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40)
  fs.writeFileSync(file, Buffer.concat([h, pcm]))
}

const types = { '.html': 'text/html', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.onnx': 'application/octet-stream' }
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  let f
  if (u === '/') f = null
  else if (u === '/page.mjs') f = path.join(here, 'page.mjs')
  else if (u.startsWith('/ort/')) f = path.join(ORT, path.basename(u))
  else if (u.startsWith('/model/')) f = path.join(root, 'model', path.basename(u))
  const head = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Resource-Policy': 'same-origin' }
  if (f === null) {
    res.writeHead(200, { ...head, 'Content-Type': 'text/html' })
    return res.end('<!doctype html><meta charset="utf-8"><title>tts wasm</title><script type="module" src="/page.mjs"></script>')
  }
  if (!f || !fs.existsSync(f)) { res.writeHead(404); return res.end() }
  res.writeHead(200, { ...head, 'Content-Type': types[path.extname(f)] || 'application/octet-stream', 'Content-Length': fs.statSync(f).size })
  fs.createReadStream(f).pipe(res)
})
await new Promise((r) => server.listen(port, '127.0.0.1', r))

const results = []
try {
  for (const variant of variantsArg.split(',')) {
    const load = os.loadavg()
    const uptime = execSync('uptime').toString().trim()
    const browser = await chromium.launch({ headless: true })
    const page = await browser.newPage()
    page.on('console', (m) => { if (m.type() === 'error') console.log('console:', m.text().slice(0, 300)) })
    await page.goto(`http://127.0.0.1:${port}/`)
    await page.waitForFunction('window.ready')
    const jobs = jobsFor(variant)
    let r
    try {
      r = await page.evaluate((cfg) => window.runModel(cfg), { url: `/model/${variant}.onnx`, jobs })
    } catch (e) {
      console.log('FAIL', variant, String(e).slice(0, 600))
      results.push({ variant, error: String(e).slice(0, 600), uptime })
      await browser.close()
      continue
    }
    await browser.close()
    const out = r.out.map((o) => {
      const audioSec = o.samples / SR
      const row = { key: o.key, ms: o.ms, audioSec, rtf: o.ms / 1000 / audioSec, durSum: o.duration.reduce((a, b) => a + b, 0), duration: o.duration }
      row.hopOk = row.durSum * 600 === o.samples
      if (o.b64) {
        const raw = Buffer.from(o.b64, 'base64')
        const f32 = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4)
        fs.writeFileSync(path.join(root, 'wasm-raw', `${variant}-${o.key}.f32`), raw)
        const fin = finish(f32)
        const [lang, n, v] = o.key.split('-')
        writeWav(path.join(outDir, `${variant}-${lang}-${n}-${v}.wav`), fin.pcm)
        Object.assign(row, { trimmedLeadMs: fin.trimmedLeadMs, trimmedTailMs: fin.trimmedTailMs, rawPeak: fin.rawPeak, gainDb: fin.gainDb })
      }
      return row
    })
    const steady = out.slice(1)
    const rtfSteady = steady.reduce((a, o) => a + o.ms / 1000, 0) / steady.reduce((a, o) => a + o.audioSec, 0)
    const row = { variant, uptime, load1: load[0], threads: r.threads, coi: r.coi, bytes: r.bytes, fetchMs: r.fetchMs, createMs: r.createMs, firstMs: out[0].ms, firstAudioSec: out[0].audioSec, rtfSteady, inputs: r.inputs, outputs: r.outputs, out }
    console.log(JSON.stringify({ ...row, out: undefined }))
    results.push(row)
  }
} finally {
  server.close()
}
fs.writeFileSync(path.join(root, `wasm-${runName}.json`), JSON.stringify(results, null, 1))
