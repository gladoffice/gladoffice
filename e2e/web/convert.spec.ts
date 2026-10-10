// SPDX-License-Identifier: Apache-2.0
// The office-format converter (packages/office-convert, tools/lo-wasm): runs only on a build
// made with GLADOFFICE_CONVERT_DIR (the LibreOffice modules are hundreds of MB, built locally).
// Each module converts a real file in its hidden converter frame, as the app does.
import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { repoRoot } from './helpers'

test.setTimeout(240_000)

/** Converts `file` to `to` in the module's frame; returns the output's first bytes and size. */
async function convertIn(page: Page, dir: string, file: string, to: string) {
  const bytes = [...new Uint8Array(await readFile(resolve(repoRoot, file)))]
  return page.evaluate(
    async ({ dir, bytes, to }) => {
      const frame = document.createElement('iframe')
      frame.hidden = true
      frame.src = `${dir}runner.html`
      const result = new Promise<{ head: number[]; size: number }>((done, fail) => {
        addEventListener('message', (event) => {
          if (event.source !== frame.contentWindow) return
          const data = event.data
          if (data.type === 'ready')
            frame.contentWindow!.postMessage(
              { type: 'job', bytes: new Uint8Array(bytes), to },
              location.origin,
            )
          else if (data.type === 'done')
            done({ head: [...data.bytes.slice(0, 8)], size: data.bytes.length })
          else if (data.type === 'error') fail(new Error(data.message))
        })
      })
      document.body.append(frame)
      return result
    },
    { dir, bytes, to },
  )
}

const ZIP = [0x50, 0x4b, 0x03, 0x04]
const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]

test('LibreOffice converts Word, PowerPoint and Excel files in the browser', async ({ page }) => {
  await page.goto('/')
  const manifest = await page.evaluate(async () => {
    const response = await fetch('convert/manifest.json')
    return response.ok ? ((await response.json()) as { modules: Record<string, string> }) : null
  })
  test.skip(!manifest, 'built without GLADOFFICE_CONVERT_DIR')
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true)
  const { writer, impress, calc } = manifest!.modules

  const doc = await convertIn(page, writer!, 'fixtures/generated/simple.docx', 'doc')
  expect(doc.head).toEqual(OLE)
  const odt = await convertIn(page, writer!, 'fixtures/generated/simple.docx', 'odt')
  expect(odt.head.slice(0, 4)).toEqual(ZIP)

  if (impress) {
    const ppt = await convertIn(page, impress, 'fixtures/generated/chart-deck.pptx', 'ppt')
    expect(ppt.head).toEqual(OLE)
  }
  if (calc) {
    const ods = await convertIn(page, calc, 'fixtures/generated/legacy-workbook.xls', 'ods')
    expect(ods.head.slice(0, 4)).toEqual(ZIP)
  }
})
