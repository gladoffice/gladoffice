// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import * as pdf from '../src/formats/pdf'
import { makeWorkbook, run, tempDir, writeMinimalPdf } from './helpers'

vi.mock(import('../src/resources'), async (original) => ({
  ...(await original()),
  officePageFiles: async () => ({ file: () => undefined }),
}))
const runPageExport = vi.hoisted(() => vi.fn())
vi.mock('../src/formats/headless-export', () => ({ runPageExport }))
vi.mock('../src/formats/diagrams', async (original) => ({
  ...(await original<typeof import('../src/formats/diagrams')>()),
  findBrowser: () => 'browser',
  DiagramBrowser: { launch: async () => ({ evaluate: async () => {}, close() {} }) },
}))

it("render draws every sheet without reading the joined PDF's text", async () => {
  const dir = tempDir()
  const book = await makeWorkbook(dir)
  const page = readFileSync(writeMinimalPdf(join(dir, 'sheet.pdf'), 'With'))
  runPageExport.mockResolvedValue({
    bytes: Buffer.concat([page, page]),
    made: {
      parts: [page.length, page.length],
      printed: ['Sales', 'Notes'],
      pictureTexts: ['IT', 'With'],
      notes: [],
    },
  })
  const read = vi.spyOn(pdf, 'pdfText')
  const result = await run(['render', book, '--out', join(dir, 'shots'), '--json'])
  expect(result.code, result.stdout + result.stderr).toBe(0)
  expect(result.json().detail.files).toHaveLength(2)
  expect(read).not.toHaveBeenCalled()

  const saved = await run(['convert', book, '--to', 'pdf', '--json'])
  expect(saved.code, saved.stdout + saved.stderr).toBe(0)
  expect(saved.json().warnings).toMatchObject([
    { code: 'text_in_picture', message: expect.stringMatching(/: "IT"$/) },
  ])
})
