// SPDX-License-Identifier: Apache-2.0
/* global Worker */
import { createServer } from 'node:http'
import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { gzipSync, brotliCompressSync, constants } from 'node:zlib'
import { firefox } from 'playwright-core'
const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)))
const vendor = path.resolve(root, '../../node_modules/pdfjs-dist')
const version = JSON.parse(await readFile(path.join(vendor, 'package.json'), 'utf8')).version
const output = path.join(root, 'profiles/pdfjs')
const wasmOpt = process.env.WASM_OPT
const modules = ['openjpeg.wasm', 'jbig2.wasm', 'qcms_bg.wasm']
const files = []
for (const name of modules) {
  const source = path.join(vendor, 'wasm', name)
  for (const variant of ['upstream', 'oz', 'o3']) {
    const target = path.join(output, variant, name)
    await mkdir(path.dirname(target), { recursive: true })
    if (variant === 'upstream') await copyFile(source, target)
    else if (process.argv.includes('--prepare')) {
      if (!wasmOpt) throw Error('WASM_OPT is required to prepare comparison profiles')
      const result = spawnSync(
        wasmOpt,
        [source, variant === 'oz' ? '-Oz' : '-O3', '--all-features', '-o', target],
        { stdio: 'inherit' },
      )
      if (result.error || result.status !== 0) throw Error(`wasm-opt failed for ${name}`)
    }
    const bytes = await readFile(target)
    files.push({
      name,
      variant,
      relative: path.relative(output, target),
      rawBytes: bytes.length,
      gzipBytes: gzipSync(bytes, { level: 9 }).length,
      brotliBytes: brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } })
        .length,
    })
  }
}
if (process.argv.includes('--prepare')) {
  console.log(JSON.stringify(files))
  process.exit(0)
}
const worker = `self.onmessage=async({data})=>{try{const start=performance.now();const module=await WebAssembly.compileStreaming(fetch('/'+data));self.postMessage({loadCompileMs:performance.now()-start,exports:WebAssembly.Module.exports(module).length})}catch(error){self.postMessage({error:String(error)})}}`
const server = createServer(async (req, res) => {
  try {
    const name = new URL(req.url, 'http://localhost').pathname
    res.setHeader('Cache-Control', 'no-store')
    if (name === '/') {
      res.setHeader('Content-Type', 'text/html')
      res.end('<!doctype html><title>PDF codec WASM compile benchmark</title>')
      return
    }
    if (name === '/worker.js') {
      res.setHeader('Content-Type', 'text/javascript')
      res.end(worker)
      return
    }
    const target = path.resolve(output, '.' + name)
    if (!target.startsWith(output + path.sep)) {
      res.writeHead(403).end()
      return
    }
    res.setHeader('Content-Type', 'application/wasm')
    res.end(await readFile(target))
  } catch {
    res.writeHead(404).end()
  }
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const trials = Number(process.env.XLSX_TRIALS ?? 3)
try {
  for (const file of files) {
    const samples = []
    for (let i = 0; i < trials; i++) {
      const browser = await firefox.launch({ headless: true })
      try {
        const page = await browser.newPage()
        await page.goto(`http://127.0.0.1:${server.address().port}`)
        const sample = await page.evaluate(
          (relative) =>
            new Promise((resolve, reject) => {
              const worker = new Worker('/worker.js', { type: 'module' })
              worker.onerror = (event) => {
                worker.terminate()
                reject(Error(event.message))
              }
              worker.onmessage = ({ data }) => {
                worker.terminate()
                if ('error' in data) reject(Error(data.error))
                else resolve(data.loadCompileMs)
              }
              worker.postMessage(relative)
            }),
          file.relative,
        )
        samples.push(sample)
      } finally {
        await browser.close()
      }
    }
    file.samples = samples
    file.medianLoadCompileMs = [...samples].sort((a, b) => a - b)[Math.floor(samples.length / 2)]
    console.log(JSON.stringify(file))
  }
  const report = {
    pdfjsVersion: version,
    recordedAt: new Date().toISOString(),
    trials,
    browser: 'Firefox',
    method:
      'Fresh browser per trial, dedicated Worker compileStreaming, no-store loopback HTTP. Compilation only; codec decode/render semantic benchmarks NOT RUN.',
    files,
  }
  await mkdir(path.join(root, 'results'), { recursive: true })
  await writeFile(
    path.join(root, 'results/profile-pdf-codecs.json'),
    JSON.stringify(report, null, 2) + '\n',
  )
} finally {
  await new Promise((resolve) => server.close(resolve))
}
