// SPDX-License-Identifier: Apache-2.0
// The office-format converter (packages/office-convert, tools/lo-wasm): runs only on a build
// made with GLADOFFICE_CONVERT_DIR (the LibreOffice modules are hundreds of MB, built locally).
// Each module converts a real file in its hidden converter frame, as the app does, and the
// result keeps the file's content (a deck there and back, a workbook's cells).
import { expect, test, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { repoRoot } from './helpers'

test.setTimeout(240_000)

/** Converts a file (a fixture's path, or bytes) to `to` in the module's frame. */
async function convertIn(page: Page, dir: string, file: string | Uint8Array, to: string) {
  const input = typeof file === 'string' ? await readFile(resolve(repoRoot, file)) : file
  // files cross into the page as base64: arrays of numbers run Firefox out of memory
  const out = await page.evaluate(
    async ({ dir, base64, to }) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
      const frame = document.createElement('iframe')
      frame.hidden = true
      frame.src = `${dir}runner.html`
      const result = new Promise<string>((done, fail) => {
        addEventListener('message', (event) => {
          if (event.source !== frame.contentWindow) return
          const data = event.data
          if (data.type === 'ready')
            frame.contentWindow!.postMessage({ type: 'job', bytes, to }, location.origin)
          else if (data.type === 'done') {
            let text = ''
            for (let i = 0; i < data.bytes.length; i += 0x8000)
              text += String.fromCharCode(...data.bytes.subarray(i, i + 0x8000))
            done(btoa(text))
          } else if (data.type === 'error') fail(new Error(data.message))
        })
      })
      document.body.append(frame)
      // one LibreOffice at a time, as the app runs it: the frame goes with its job
      return result.finally(() => frame.remove())
    },
    { dir, base64: Buffer.from(input).toString('base64'), to },
  )
  return new Uint8Array(Buffer.from(out, 'base64'))
}

/** A zip's part as text. */
const part = (zip: Uint8Array, name: string) => strFromU8(unzipSync(zip)[name]!)

const ZIP = [0x50, 0x4b, 0x03, 0x04]
const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]

test('LibreOffice converts Word, PowerPoint and Excel files in the browser', async ({
  page,
  browserName,
}) => {
  // Firefox keeps each removed converter frame's 1 GiB of shared memory: the fourth fresh
  // LibreOffice in one page runs out of memory (TODO.md, converter: reuse one per module)
  test.skip(browserName === 'firefox', 'Firefox: a fresh LibreOffice per file runs out of memory')
  await page.goto('/')
  const manifest = await page.evaluate(async () => {
    const response = await fetch('convert/manifest.json')
    return response.ok ? ((await response.json()) as { modules: Record<string, string> }) : null
  })
  test.skip(!manifest, 'built without GLADOFFICE_CONVERT_DIR')
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true)
  const { writer, impress, calc } = manifest!.modules

  const doc = await convertIn(page, writer!, 'fixtures/generated/simple.docx', 'doc')
  expect([...doc.slice(0, 8)]).toEqual(OLE)
  const odt = await convertIn(page, writer!, 'fixtures/generated/simple.docx', 'odt')
  expect([...odt.slice(0, 4)]).toEqual(ZIP)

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
})
