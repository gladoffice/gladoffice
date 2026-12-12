// SPDX-License-Identifier: Apache-2.0
// One MCP server process runs the Docs ops (which install jsdom, src/dom.ts) and OCR; tesseract.js
// must still take its file paths as paths (docs/spec/pdf-agent.md, OCR without the app).
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { ensureDom } from '../src/dom'
import { run, tempDir } from './helpers'

it('OCR runs after the Docs ops installed a DOM in the same process', async () => {
  await ensureDom()
  const dir = tempDir()
  writeFileSync(join(dir, 'ops.json'), JSON.stringify([{ op: 'pdf_ocr' }]))
  const out = join(dir, 'searchable.pdf')
  const scan = resolve(__dirname, 'fixtures/ocr/scan.pdf')
  const r = await run(['pdf', 'apply', scan, '--ops', join(dir, 'ops.json'), '--out', out])
  expect(r.code, r.stdout + r.stderr).toBe(0)
  const read = (await run(['pdf', 'read', out, '--json'])).json()
  expect(read.detail.pages_read[0].text).toContain('Invoice')
}, 180_000)
