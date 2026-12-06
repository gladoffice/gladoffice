// SPDX-License-Identifier: Apache-2.0
// HTML to PDF in a local browser (docs/spec/conversions.md, the PDF editor's layout): nothing in
// the HTML runs and nothing is fetched from outside, whatever the input asks for.
import { createServer } from 'node:http'
import { type AddressInfo } from 'node:net'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { findBrowser } from '../src/formats/diagrams'
import { run, tempDir } from './helpers'

const requests: string[] = []
const server = createServer((req, res) => {
  requests.push(req.url ?? '')
  res.end()
})
beforeAll(() => new Promise<void>((done) => server.listen(0, '127.0.0.1', done)))
afterAll(() => new Promise<void>((done) => server.close(() => done())))

it.skipIf(!findBrowser())(
  'convert html to pdf runs no script and requests nothing',
  async () => {
    const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    const dir = tempDir()
    const input = join(dir, 'page.html')
    writeFileSync(
      input,
      [
        `<script>fetch("${at}/script")</script>`,
        `<img src="${at}/img.png" onerror="fetch('${at}/onerror')">`,
        `<p style="background:url(${at}/css.png)">Kept text</p>`,
        `<style>@import "${at}/import.css"; p{color:#123}</style>`,
        `<link rel="stylesheet" href="${at}/link.css"><iframe src="${at}/frame"></iframe>`,
      ].join('\n'),
    )
    const out = join(dir, 'page.pdf')
    const r = await run(['convert', input, '--to', 'pdf', '--out', out, '--json'])
    expect(r.code, r.stdout).toBe(0)
    expect((await PDFDocument.load(readFileSync(out))).getPageCount()).toBeGreaterThan(0)
    expect(requests).toEqual([])
  },
  120_000,
)
