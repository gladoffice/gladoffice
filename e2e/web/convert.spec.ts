// SPDX-License-Identifier: Apache-2.0
// The office-format converter (packages/office-convert, tools/lo-wasm): runs only on a build
// made with GLADOFFICE_CONVERT_DIR (the LibreOffice modules are hundreds of MB, built locally).
// Each module's frame is driven as the app's runner drives it: one frame per module, its
// LibreOffice converting file after file, and the results keep the files' content (a deck
// there and back, a workbook's cells).
import { expect, test, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { FILTERS, type ConvertFormat } from '@gladoffice/office-convert'
import { repoRoot } from './helpers'

test.setTimeout(300_000)

/**
 * Converts a file (a fixture's path, or bytes) to `to` in the module's frame, opening the
 * frame on the module's first file and reusing it after.
 */
async function convertIn(page: Page, dir: string, file: string | Uint8Array, to: ConvertFormat) {
  const input = typeof file === 'string' ? await readFile(resolve(repoRoot, file)) : file
  // files cross into the page as base64: arrays of numbers run Firefox out of memory
  const out = await page.evaluate(
    async ({ dir, base64, to, filter }) => {
      type Frame = { frame: HTMLIFrameElement; ready: Promise<void> }
      const frames = ((window as unknown as { converters?: Record<string, Frame> }).converters ??=
        {})
      if (!frames[dir]) {
        const frame = document.createElement('iframe')
        frame.hidden = true
        frame.src = `${dir}runner.html`
        const ready = new Promise<void>((done) => {
          const onReady = (event: MessageEvent) => {
            if (event.source !== frame.contentWindow || event.data.type !== 'ready') return
            removeEventListener('message', onReady)
            done()
          }
          addEventListener('message', onReady)
        })
        document.body.append(frame)
        frames[dir] = { frame, ready }
      }
      const { frame, ready } = frames[dir]
      await ready
      const id = crypto.randomUUID()
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
      let onMessage!: (event: MessageEvent) => void
      const result = new Promise<string>((done, fail) => {
        onMessage = (event) => {
          if (event.source !== frame.contentWindow || event.data.id !== id) return
          if (event.data.type === 'done') {
            let text = ''
            const out: Uint8Array = event.data.bytes
            for (let i = 0; i < out.length; i += 0x8000)
              text += String.fromCharCode(...out.subarray(i, i + 0x8000))
            done(btoa(text))
          } else if (event.data.type === 'error') fail(new Error(event.data.message))
        }
        addEventListener('message', onMessage)
      })
      frame.contentWindow!.postMessage({ type: 'job', id, bytes, to, filter }, location.origin)
      return result.finally(() => removeEventListener('message', onMessage))
    },
    { dir, base64: Buffer.from(input).toString('base64'), to, filter: FILTERS[to] },
  )
  return new Uint8Array(Buffer.from(out, 'base64'))
}

/** A zip's part as text. */
const part = (zip: Uint8Array, name: string) => strFromU8(unzipSync(zip)[name]!)

const ZIP = [0x50, 0x4b, 0x03, 0x04]
const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]

test('one LibreOffice converts file after file', async ({ page }) => {
  await page.goto('/')
  const manifest = await page.evaluate(async () => {
    const response = await fetch('convert/manifest.json')
    // a static host answers a missing file with the app shell, like @gladoffice/office-convert expects
    if (!response.ok) return null
    try {
      return (await response.json()) as { modules: Record<string, string> }
    } catch {
      return null
    }
  })
  test.skip(!manifest, 'built without GLADOFFICE_CONVERT_DIR')
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true)
  const { writer, impress, calc } = manifest!.modules

  const doc = await convertIn(page, writer!, 'fixtures/generated/simple.docx', 'doc')
  expect([...doc.slice(0, 8)]).toEqual(OLE)
  // more files than Firefox held fresh LibreOffices for (it kept each one's memory)
  for (let i = 0; i < 5; i++) {
    const odt = await convertIn(page, writer!, 'fixtures/generated/simple.docx', 'odt')
    expect([...odt.slice(0, 4)]).toEqual(ZIP)
  }
  // and back: a converted file converts again
  const docx = await convertIn(page, writer!, doc, 'docx')
  expect(part(docx, 'word/document.xml')).toContain('<w:t')

  if (impress) {
    // a deck there and back: its one slide and its title come back
    const ppt = await convertIn(page, impress, 'fixtures/generated/chart-deck.pptx', 'ppt')
    expect([...ppt.slice(0, 8)]).toEqual(OLE)
    const pptx = await convertIn(page, impress, ppt, 'pptx')
    const slides = Object.keys(unzipSync(pptx)).filter((n) =>
      /^ppt\/slides\/slide\d+\.xml$/.test(n),
    )
    expect(slides).toHaveLength(1)
    expect(part(pptx, slides[0]!)).toContain('Quarterly numbers')
  }
  if (calc) {
    const ods = await convertIn(page, calc, 'fixtures/generated/legacy-workbook.xls', 'ods')
    expect([...ods.slice(0, 4)]).toEqual(ZIP)
    const content = part(ods, 'content.xml')
    expect(content).toContain('<text:p>Old</text:p>')
    expect(content).toContain('<text:p>10</text:p>')
  }
  // one frame per module, however many files
  expect(await page.locator('iframe[src$="runner.html"]').count()).toBe(
    [writer, impress, calc].filter(Boolean).length,
  )
})
