// SPDX-License-Identifier: Apache-2.0
// pdf apply without a local browser (docs/spec/agent-connector.md, Unavailable here).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { PNG } from 'pngjs'
import { describe, expect, it, vi } from 'vitest'
import { run, tempDir } from './helpers'

vi.mock('../src/browser-path', async (original) => ({
  ...(await original<typeof import('../src/browser-path')>()),
  findBrowser: () => null,
}))

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }

describe('pdf apply without a browser', () => {
  it('pdf_compress on a high-resolution scan answers unavailable with the install hint', async () => {
    const dir = tempDir()
    const png = new PNG({ width: 400, height: 400 })
    for (let i = 0; i < png.data.length; i++) png.data[i] = i % 4 === 3 ? 255 : (i * 37) & 255
    const pdf = await PDFDocument.create()
    const image = await pdf.embedPng(PNG.sync.write(png))
    pdf.addPage([200, 200]).drawImage(image, { x: 10, y: 10, width: 36, height: 36 })
    const file = join(dir, 'scan.pdf')
    const original = await pdf.save()
    writeFileSync(file, original)
    const opsPath = join(dir, 'ops.json')
    writeFileSync(opsPath, JSON.stringify([{ op: 'pdf_compress', quality: 'medium' }]))
    const r = await run(['pdf', 'apply', file, '--ops', opsPath, '--json'], { env })
    expect(r.code, r.stdout).toBe(4)
    expect(r.json()).toMatchObject({
      code: 'unavailable',
      detail: { needs: 'browser', install_hint: expect.any(String) },
    })
    expect(readFileSync(file)).toEqual(Buffer.from(original))
  })
})
