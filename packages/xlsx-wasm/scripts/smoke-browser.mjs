// SPDX-License-Identifier: Apache-2.0
/* global window */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { build } from 'vite'
import { firefox, chromium, webkit } from 'playwright-core'
const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)))
const out = path.join(root, 'results/browser-dist')
await build({
  configFile: false,
  root: path.join(root, 'tests/browser'),
  logLevel: 'warn',
  build: { outDir: out, emptyOutDir: true, minify: true },
  worker: { format: 'es' },
})
const server = createServer(async (req, res) => {
  try {
    const name = new URL(req.url, 'http://localhost').pathname
    const file = path.resolve(out, '.' + (name === '/' ? '/index.html' : name))
    if (!file.startsWith(out + path.sep)) {
      res.writeHead(403).end()
      return
    }
    res.setHeader(
      'Content-Type',
      file.endsWith('.wasm')
        ? 'application/wasm'
        : file.endsWith('.js')
          ? 'text/javascript'
          : file.endsWith('.html')
            ? 'text/html'
            : 'application/octet-stream',
    )
    res.end(await readFile(file))
  } catch {
    res.writeHead(404).end()
  }
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
let browser
try {
  const kind = process.env.XLSX_BROWSER ?? 'firefox'
  browser = await { firefox, chromium, webkit }[kind].launch({
    headless: true,
    ...(kind === 'chromium'
      ? { executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium', args: ['--no-sandbox'] }
      : {}),
  })
  const page = await browser.newPage()
  const wasmRequests = []
  page.on('request', (r) => {
    if (r.url().includes('.wasm')) wasmRequests.push(r.url())
  })
  await page.addInitScript(() => {
    window.mainThreadWasmCalls = 0
    for (const key of ['compile', 'compileStreaming', 'instantiate', 'instantiateStreaming']) {
      const original = WebAssembly[key]
      WebAssembly[key] = function (...args) {
        window.mainThreadWasmCalls++
        return original.apply(this, args)
      }
    }
  })
  await page.goto(`http://127.0.0.1:${server.address().port}`)
  await page.waitForFunction(() => typeof window.runWorkerSmoke === 'function')
  await page.waitForTimeout(200)
  assert.equal(wasmRequests.length, 0, 'WASM downloaded before any intent or prewarm')
  const result = await page.evaluate(() => window.runWorkerSmoke())
  assert.deepEqual(result, {
    cells: [1, 2, 2],
    indexed: true,
    identical: true,
    bytesIntact: true,
    entryIsBytes: true,
    calculated: 100,
  })
  assert.equal(
    await page.evaluate(() => window.mainThreadWasmCalls),
    0,
    'WASM compiled on main thread',
  )
  assert.ok(wasmRequests.length > 0, 'WASM did not load in worker')
  console.log(
    JSON.stringify({
      browser: kind,
      version: browser.version(),
      result,
      wasmRequests,
      mainThreadWasmCalls: 0,
      wasmBeforeIntent: 0,
    }),
  )
} finally {
  await browser?.close()
  await new Promise((resolve) => server.close(resolve))
}
