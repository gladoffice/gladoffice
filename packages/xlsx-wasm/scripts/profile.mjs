// SPDX-License-Identifier: Apache-2.0
/* global Worker */
import { createServer } from 'node:http'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { gzipSync, brotliCompressSync, constants } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import os from 'node:os'
import { chromium, firefox, webkit } from 'playwright-core'
import { makeFixture } from './fixture.mjs'
const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)))
const profiles = process.env.XLSX_PROFILES?.split(',') ?? ['release', 'small', 'speed']
const trials = Number(process.env.XLSX_TRIALS ?? 5)
const rows = Number(process.env.XLSX_ROWS ?? 1000)
const fixture = await makeFixture(rows)
const browserKind = process.env.XLSX_BROWSER ?? 'chromium'
const workerSource = `self.onmessage = async ({ data: { profile, rows } }) => {
  let stage = 'init';
  try {
    const start = performance.now();
    const { default: init, XlsxEngine } = await import('/profiles/' + profile + '/gladoffice_xlsx_wasm.js');
    const module = await init({ module_or_path: new URL('/profiles/' + profile + '/gladoffice_xlsx_wasm_bg.wasm', self.location.origin) });
    const engine = new XlsxEngine();
    const loadMs = performance.now() - start;
    const bytes = new Uint8Array(await (await fetch('/fixture.xlsx')).arrayBuffer());
    stage = 'open';
    const parsedAt = performance.now();
    const book = engine.open(bytes, 'benchmark.xlsx', 'en', undefined);
    if (book.sheets.length !== 1 || book.sheets[0].rowCount !== rows) throw Error('Workbook metadata mismatch');
    if (book.sheets[0].freeze !== null) throw Error('Nullable native JSON field became undefined');
    stage = 'range';
    const values = engine.read_range(book.sessionId, book.sheets[0].id, {startRow:0,endRow:rows-1,startColumn:0,endColumn:2});
    if (values.cells.length !== rows * 3 || !values.indexingComplete) throw Error('Workbook cells mismatch');
    const parseMs = performance.now() - parsedAt;
    const reads = [{ sheet:'Sheet1', range:{startRow:0,endRow:0,startColumn:2,endColumn:2} }];
    const recalcAt = performance.now();
    stage = 'recalc';
    const result = engine.recalc_cells(book.sessionId, [{sheet:'Sheet1',row:0,column:0,input:'21'}], reads);
    const coldRecalcMs = performance.now() - recalcAt;
    if(result.cells[0].number !== 42 || result.cached) throw Error('IronCalc cold result mismatch');
    const warm = [];
    for(let i=0;i<10;i++) {
      const now = performance.now();
      const value = engine.recalc_cells(book.sessionId, [{sheet:'Sheet1',row:0,column:0,input:String(22+i)}], reads);
      warm.push(performance.now()-now);
      if(!value.cached || value.cells[0].number !== (22+i)*2) throw Error('IronCalc warm result mismatch');
    }
    stage = 'archive';
    const clean = engine.save_archive(bytes, {});
    if(clean.length !== bytes.length || clean.some((b,i)=>b!==bytes[i])) throw Error('Clean roundtrip changed bytes');
    const original = engine.read_entries(bytes, ['xl/worksheets/sheet1.xml','customXml/untouched.xml']);
    const updatedXml = new TextDecoder().decode(original[0].bytes).replace('<v>1</v>', '<v>77</v>');
    const edited = engine.save_archive(bytes, { replacements:[{name:'xl/worksheets/sheet1.xml',bytes:new TextEncoder().encode(updatedXml)}] });
    const restored = engine.read_entries(edited, ['customXml/untouched.xml']);
    if(restored[0].bytes.some((b,i)=>b!==original[1].bytes[i])) throw Error('Unrelated entry changed');
    const reopened = engine.open(edited, 'edited.xlsx', 'en', undefined);
    const first = engine.read_range(reopened.sessionId, reopened.sheets[0].id, {startRow:0,endRow:0,startColumn:0,endColumn:0});
    if(first.cells[0].value !== 77) throw Error('Edited cell did not reopen: '+JSON.stringify(first.cells[0]));
    stage = 'convert';
    const converted = engine.convert_workbook(bytes);
    const convertedBook = engine.open(converted, 'converted.xlsx', 'en', undefined);
    if(convertedBook.sheets[0].rowCount !== rows) throw Error('Calamine conversion failed');
    const formulas = engine.read_formula_cells(book.sessionId, book.sheets[0].id);
    if(formulas.cells.length !== rows) throw Error('Formula index mismatch');
    let invalidRejected = false;
    try { engine.open(new Uint8Array([0,1,2]),'bad.xlsx','en',undefined) } catch { invalidRejected = true }
    if(!invalidRejected) throw Error('Invalid ZIP was not rejected');
    engine.close(book.sessionId); engine.close(reopened.sessionId); engine.close(convertedBook.sessionId);
    engine.free();
    self.postMessage({loadMs,parseMs,coldRecalcMs,warmRecalcMs:warm,memoryBytes:module.memory.buffer.byteLength, assertions:9});
  } catch(error) { self.postMessage({error:String(error),stack:error?.stack,stage}) }
}`
const server = createServer(async (request, response) => {
  try {
    const name = decodeURIComponent(new URL(request.url, 'http://localhost').pathname)
    response.setHeader('Cache-Control', 'no-store')
    if (name === '/') {
      response.setHeader('Content-Type', 'text/html')
      response.end('<!doctype html><title>GladOffice XLSX worker benchmark</title>')
      return
    }
    if (name === '/worker.js') {
      response.setHeader('Content-Type', 'text/javascript')
      response.end(workerSource)
      return
    }
    if (name === '/fixture.xlsx') {
      response.end(fixture)
      return
    }
    const file = path.resolve(root, '.' + name)
    if (!file.startsWith(root + path.sep)) {
      response.writeHead(403).end()
      return
    }
    response.setHeader(
      'Content-Type',
      file.endsWith('.wasm') ? 'application/wasm' : 'text/javascript',
    )
    response.end(await readFile(file))
  } catch {
    response.writeHead(404).end()
  }
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const origin = `http://127.0.0.1:${server.address().port}`
const measurements = []
try {
  for (const profile of profiles) {
    const bytes = await readFile(path.join(root, 'profiles', profile, 'gladoffice_xlsx_wasm_bg.wasm'))
    const samples = []
    let version
    for (let trial = 0; trial < trials; trial++) {
      const launcher = { chromium, firefox, webkit }[browserKind]
      if (!launcher) throw new Error(`Unknown browser ${browserKind}`)
      const browser = await launcher.launch({
        headless: true,
        ...(browserKind === 'chromium'
          ? {
              executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium',
              args: ['--no-sandbox'],
            }
          : process.env.FIREFOX_PATH && browserKind === 'firefox'
            ? { executablePath: process.env.FIREFOX_PATH }
            : {}),
      })
      try {
        version = browser.version()
        const page = await browser.newPage()
        await page.goto(origin)
        const sample = await page.evaluate(
          ({ profile, rows }) =>
            new Promise((resolve, reject) => {
              const worker = new Worker('/worker.js', { type: 'module' })
              const start = performance.now()
              const timer = setTimeout(() => {
                worker.terminate()
                reject(Error('Worker timed out'))
              }, 180000)
              worker.onerror = (event) => {
                clearTimeout(timer)
                worker.terminate()
                reject(Error(event.message))
              }
              worker.onmessage = ({ data }) => {
                clearTimeout(timer)
                worker.terminate()
                if ('error' in data)
                  reject(Error(data.stage + ': ' + data.error + ' ' + data.stack))
                else resolve({ ...data, workerRoundtripMs: performance.now() - start })
              }
              worker.postMessage({ profile, rows })
            }),
          { profile, rows },
        )
        samples.push(sample)
      } finally {
        await browser.close()
      }
    }
    const median = (values) => {
      const sorted = [...values].sort((a, b) => a - b)
      return (
        (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2
      )
    }
    const result = {
      profile,
      rawBytes: bytes.length,
      gzipBytes: gzipSync(bytes, { level: 9 }).length,
      brotliBytes: brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } })
        .length,
      browser: browserKind,
      browserVersion: version,
      fixtureRows: rows,
      fixtureBytes: fixture.length,
      trials,
      medianLoadMs: median(samples.map((s) => s.loadMs)),
      medianParseMs: median(samples.map((s) => s.parseMs)),
      medianColdRecalcMs: median(samples.map((s) => s.coldRecalcMs)),
      medianWarmRecalcMs: median(samples.flatMap((s) => s.warmRecalcMs)),
      samples,
    }
    measurements.push(result)
    console.log(JSON.stringify(result))
  }
  const report = {
    recordedAt: new Date().toISOString(),
    cpu: os.cpus()[0]?.model,
    cores: os.cpus().length,
    platform: os.platform(),
    node: process.version,
    method:
      'Fresh browser process per trial; no-store loopback HTTP; actual dedicated module Worker; unthrottled CPU/network. Cold load includes glue import, fetch, streaming compile/instantiate and constructor, excludes browser startup. Not an internet-load prediction.',
    measurements,
  }
  await mkdir(path.join(root, 'results'), { recursive: true })
  await writeFile(
    path.join(root, 'results', `profile-${browserKind}-${rows}.json`),
    JSON.stringify(report, null, 2) + '\n',
  )
} finally {
  await new Promise((resolve) => server.close(resolve))
}
