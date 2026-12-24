// SPDX-License-Identifier: Apache-2.0
// File › Import Illustrator or PDF… (docs/spec/svg-editor.md, Import of .ai and PDF): the
// importer's SVG becomes editable layers of the editor's own model.
import { describe, expect, it } from 'vitest'
import type { SceneNode } from '../model/types'
import { exportStaticSvg } from './svg-export'
import { readSvgFile } from './svg-file'
import { importSvg } from './svg-import'
import { PAGES_AT_ONCE, vectorDrawings } from './vector-file'
import { testPdf as pdf, testPdfium as pdfium } from './vector-testing'

const layers = (svg: string): SceneNode[] =>
  Object.values(readSvgFile(svg, 'art.svg').project.nodes).filter((n) => n.name !== 'Background')

it('what an imported page says of clips, blending, layers and strokes reaches the drawing', () => {
  const { project } = importSvg(
    '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><defs>' +
      '<clipPath id="clip1"><path d="M0 0L90 0L90 90Z" clip-rule="evenodd"/></clipPath>' +
      '<radialGradient id="gradient1" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="20" fx="0" fy="0" gradientTransform="matrix(2 0 0 -0.5 50 50)"><stop offset="0" stop-color="#ff0000"/></radialGradient></defs>' +
      '<g id="a" display="none" mix-blend-mode="multiply" opacity="0.5" clip-path="url(#clip1)"><path d="M0 0L9 9" fill="none" stroke="#000000" stroke-width="2" stroke-miterlimit="10"/></g>' +
      '<text x="5" y="50" font-size="12" font-family="Lato" style="font-kerning:none;font-variant-ligatures:none">AV</text>' +
      '<g id="b" style="isolation:isolate"><path id="p" d="M0 0L9 9L9 0Z" fill="url(#gradient1)"/></g></svg>',
  )
  expect(project.nodes.a).toMatchObject({
    clip: true,
    visible: false,
    blend: 'multiply',
    opacity: 0.5,
  })
  const svg = exportStaticSvg({
    ...project,
    nodes: { ...project.nodes, a: { ...project.nodes.a!, visible: true } },
  })
  for (const kept of [
    'clip-rule="evenodd"',
    'stroke-miterlimit="10"',
    'isolation:isolate',
    'font-kerning:none',
    'font-variant-ligatures:none',
    'gradientTransform="matrix(2 0 0 -0.5 50 50)"',
    'mix-blend-mode',
  ])
    expect(svg).toContain(kept)
})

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
