// SPDX-License-Identifier: Apache-2.0
// File › Import Illustrator or PDF… (docs/spec/svg-editor.md, Import of .ai and PDF): the
// importer's SVG becomes editable layers of the editor's own model.
import { describe, expect, it } from 'vitest'
import type { SceneNode } from '../model/types'
import { readSvgFile } from './svg-file'
import { PAGES_AT_ONCE, vectorDrawings } from './vector-file'
import { testPdf as pdf, testPdfium as pdfium } from './vector-testing'

const layers = (svg: string): SceneNode[] =>
  Object.values(readSvgFile(svg, 'art.svg').project.nodes).filter((n) => n.name !== 'Background')

describe('Import Illustrator or PDF', () => {
  it('paths, text and clipping paths become editable layers', async () => {
    const bytes = await pdf(
      '1 0 0 rg 10 10 m 50 10 l 30 40 l h f ' +
        'q 0 0 50 50 re W n 0 0 1 rg 0 0 200 100 re f Q ' +
        'BT 0 0 0 rg /F1 12 Tf 20 70 Td (Hello) Tj ET',
    )
    const imported = await vectorDrawings(await pdfium(), bytes, 'logo.ai')
    if ('error' in imported) throw new Error(imported.error)
    expect(imported.drawings.map((d) => d.name)).toEqual(['logo.svg'])
    const nodes = layers(imported.drawings[0]!.svg)
    expect(nodes.some((n) => n.type === 'path' && JSON.stringify(n).includes('#ff0000'))).toBe(true)
    expect(nodes.some((n) => n.type === 'group' && n.clip)).toBe(true)
    // Helvetica draws as Liberation Sans: the text stays text
    expect(nodes.find((n) => n.type === 'text')).toMatchObject({ text: 'Hello' })
  })

  it('every page opens as its own drawing, at most ten at once', async () => {
    const twelve = await pdf(...Array.from({ length: 12 }, () => '0 0 10 10 re f'))
    const imported = await vectorDrawings(await pdfium(), twelve, 'sheet.pdf')
    if ('error' in imported) throw new Error(imported.error)
    expect(imported.drawings).toHaveLength(PAGES_AT_ONCE)
    expect(imported.drawings[1]!.name).toBe('sheet 2.svg')
    expect(imported.notes).toContainEqual({
      key: 'io.vector.morePages',
      vars: { count: PAGES_AT_ONCE, total: 12 },
    })
  })

  it('an .ai without PDF content and a PostScript file say why', async () => {
    const m = await pdfium()
    const noPdf = await pdf(
      'BT /F1 8 Tf 10 50 Td (This is an Adobe Illustrator File that was saved without PDF Content.) Tj ET',
    )
    expect(await vectorDrawings(m, noPdf, 'old.ai')).toEqual({ error: 'io.vector.aiWithoutPdf' })
    const eps = new TextEncoder().encode('%!PS-Adobe-3.0\n')
    expect(await vectorDrawings(m, eps, 'old.ai')).toEqual({ error: 'io.vector.postscript' })
    expect(await vectorDrawings(m, new Uint8Array([1, 2, 3]), 'x.pdf')).toEqual({
      error: 'io.vector.importFailed',
    })
  })

  it('the pages asked for are the ones converted', async () => {
    const three = await pdf('0 0 10 10 re f', '0 0 20 20 re f', '0 0 30 30 re f')
    const imported = await vectorDrawings(await pdfium(), three, 'art.ai', [2])
    if ('error' in imported) throw new Error(imported.error)
    expect(imported.drawings.map((d) => d.name)).toEqual(['art 3.svg'])
    expect(imported.notes).toEqual([])
  })
})
