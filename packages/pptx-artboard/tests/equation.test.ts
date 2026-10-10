// SPDX-License-Identifier: Apache-2.0
// Equations in PowerPoint files (docs/spec/editors.md, Equations).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { createDocument, createImage, type ImageElement } from '@gladoffice/artboard/model'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx } from '../src/index'

const repo = resolve(import.meta.dirname, '../../..')
const png = `data:image/png;base64,${readFileSync(resolve(repo, 'apps/web/public/icon-192.png')).toString('base64')}`

describe('equations', () => {
  it('equations round-trip through PowerPoint as pictures with their LaTeX', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Maths' })
    const latex = 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}'
    doc.pages[0]!.elements.push(
      createImage({ src: png, x: 100, y: 100, width: 400, height: 120, equation: latex }),
    )
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const xml = strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']!)
    expect(xml).toMatch(/name="Equation 1" descr="x = \\frac\{-b \\pm/)
    const { doc: back } = await importPptx(bytes)
    const el = back.pages[0]!.elements.find((e) => e.type === 'image') as ImageElement
    expect(el.equation).toBe(latex)
  })
})
