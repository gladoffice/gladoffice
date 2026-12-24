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

/** 80 x 80 pixels, red. */
const RED_JPEG =
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCABQAFADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDLoooriPpgooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigD/9k='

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

  it('a scan is redacted without a JPEG, and a later op fails for its own reason', async () => {
    const dir = tempDir()
    const pdf = await PDFDocument.create()
    const page = pdf.addPage([200, 200])
    page.drawImage(await pdf.embedJpg(RED_JPEG), { x: 0, y: 0, width: 200, height: 200 })
    const file = join(dir, 'scan.pdf')
    writeFileSync(file, await pdf.save())
    const areas = [{ page: 1, rect: { left: 20, bottom: 20, right: 90, top: 60 } }]
    const apply = (ops: unknown[]) => {
      writeFileSync(join(dir, 'ops.json'), JSON.stringify(ops))
      return run(['pdf', 'apply', file, '--ops', join(dir, 'ops.json'), '--json'], { env })
    }
    const redact = { op: 'pdf_redact_area', areas }
    const failed = await apply([redact, { op: 'pdf_pages_delete', pages: [9] }])
    expect(failed.code, failed.stdout).not.toBe(0)
    expect(failed.json().code).not.toBe('unavailable')
    const done = await apply([redact])
    expect(done.code, done.stdout).toBe(0)
  })
})
