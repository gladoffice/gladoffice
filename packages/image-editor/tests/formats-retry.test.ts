// SPDX-License-Identifier: Apache-2.0
// A format's WASM download that failed (docs/spec/quality.md, Bad networks): the worker that
// holds the module lives on, so the next try must download it again.
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { colourPdf } from './pdf-fixture'

const wasm = (path: string) =>
  new Uint8Array(readFileSync(new URL(`../../../node_modules/${path}`, import.meta.url)))
const broken = new Uint8Array([0, 1, 2])

it('AVIF is written once its encoder arrives, after a first try without it', async () => {
  const { avifBytes } = await import('../src/formats/avif-encode')
  const picture = { width: 16, height: 12, data: new Uint8ClampedArray(16 * 12 * 4).fill(200) }
  await expect(avifBytes(picture, 80, broken)).rejects.toThrow()
  const avif = await avifBytes(picture, 80, wasm('@jsquash/avif/codec/enc/avif_enc.wasm'))
  expect(String.fromCharCode(...avif.subarray(4, 12))).toBe('ftypavif')
})

it('a PDF opens as a picture once PDFium arrives, after a first try without it', async () => {
  const { openPdf } = await import('../src/formats/pdf-page')
  const pdf = colourPdf([{ width: 72, height: 36, rgb: [1, 0, 0] }])
  await expect(openPdf(pdf, broken)).rejects.toThrow()
  const pages = await openPdf(pdf, wasm('@embedpdf/pdfium/dist/pdfium.wasm'))
  expect(pages.count).toBe(1)
  pages.close()
})
