// SPDX-License-Identifier: Apache-2.0
// The element menu's Edit Points and Set as Default Shape in PowerPoint files
// (docs/spec/editors.md, Context menus).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  absoluteCommands,
  createDocument,
  createShape,
  type ShapeElement,
} from '@gladoffice/artboard/model'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx, savePptxOnto, type PptxBase } from '../src/index'

const repo = resolve(import.meta.dirname, '../../..')

describe('Edit Points', () => {
  it('edit points saves as custom geometry', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Points' })
    const box = createShape({ x: 100, y: 100, width: 400, height: 400 })
    box.path = 'M0 0L100 0L60 100Z'
    doc.pages[0]!.elements.push(box)
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    expect(strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']!)).toContain('<a:custGeom>')
    const { doc: back } = await importPptx(bytes)
    const shape = back.pages[0]!.elements.at(-1) as ShapeElement
    const round = (n: number) => Math.round(n)
    expect(absoluteCommands(shape.path!).map((c) => [c.op, ...c.pts.map(round)])).toEqual([
      ['M', 0, 0],
      ['L', 100, 0],
      ['L', 60, 100],
      ['Z'],
    ])
  })
})

describe('Set as Default Shape', () => {
  it('the default shape round-trips through PowerPoint', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Defaults' })
    doc.defaultShape = { fill: '#FF0000', stroke: '#00AA00', strokeWidth: 4 }
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const theme = strFromU8(unzipSync(bytes)['ppt/theme/theme1.xml']!)
    expect(theme).toMatch(/<a:objectDefaults><a:spDef><a:spPr><a:solidFill><a:srgbClr val="FF0000"/)
    const { doc: back } = await importPptx(bytes)
    expect(back.defaultShape).toEqual({ fill: '#FF0000', stroke: '#00AA00', strokeWidth: 4 })
  })

  it('saving onto a deck writes the theme only when the default changed', async () => {
    const original = new Uint8Array(
      readFileSync(resolve(repo, 'packages/pptx-engine/tests/fixtures/01_standard_business.pptx')),
    )
    const { doc, source } = await importPptx(original)
    const base: PptxBase = { bytes: original, source, snapshot: structuredClone(doc) }
    const themes = (b: Uint8Array) =>
      Object.entries(unzipSync(b)).filter(([n]) => n.startsWith('ppt/theme/') && !n.endsWith('/'))
    const unchanged = (await savePptxOnto(doc, base)).bytes
    expect(themes(unchanged).map(([n, v]) => [n, strFromU8(v)])).toEqual(
      themes(original).map(([n, v]) => [n, strFromU8(v)]),
    )
    doc.defaultShape = { fill: '#123456', strokeWidth: 0 }
    const saved = (await savePptxOnto(doc, base)).bytes
    const { doc: back } = await importPptx(saved)
    expect(back.defaultShape).toEqual({ fill: '#123456', strokeWidth: 0 })
  })

  /** The fixture deck with these theme object defaults (as PowerPoint writes them). */
  const withDefaults = (defaults: string) => {
    const zip = unzipSync(
      new Uint8Array(
        readFileSync(
          resolve(repo, 'packages/pptx-engine/tests/fixtures/01_standard_business.pptx'),
        ),
      ),
    )
    const name = 'ppt/theme/theme1.xml'
    zip[name] = strToU8(
      strFromU8(zip[name]!).replace(
        /<a:objectDefaults\/>|<a:objectDefaults>[\s\S]*?<\/a:objectDefaults>/,
        `<a:objectDefaults>${defaults}</a:objectDefaults>`,
      ),
    )
    return zipSync(zip)
  }
  const STYLE =
    '<a:style><a:lnRef idx="2"><a:schemeClr val="accent1"><a:shade val="50000"/></a:schemeClr></a:lnRef>' +
    '<a:fillRef idx="1"><a:schemeClr val="accent1"/></a:fillRef><a:effectRef idx="0"><a:schemeClr val="accent1"/></a:effectRef>' +
    '<a:fontRef idx="minor"><a:schemeClr val="lt1"/></a:fontRef></a:style>'

  it('an empty spDef spPr is no default, whatever the text box and line defaults say', async () => {
    const bytes = withDefaults(
      `<a:spDef><a:spPr/><a:bodyPr rtlCol="0" anchor="ctr"/><a:lstStyle/>${STYLE}</a:spDef>` +
        '<a:lnDef><a:spPr><a:ln w="38100"><a:solidFill><a:srgbClr val="00FF00"/></a:solidFill></a:ln></a:spPr>' +
        '<a:bodyPr/><a:lstStyle/></a:lnDef>' +
        '<a:txDef><a:spPr><a:noFill/></a:spPr><a:bodyPr wrap="none" rtlCol="0"/><a:lstStyle/></a:txDef>',
    )
    expect((await importPptx(bytes)).doc.defaultShape).toBeUndefined()
  })

  it('a changed default shape keeps the spDef style and the other object defaults', async () => {
    const txDef =
      '<a:txDef><a:spPr><a:noFill/></a:spPr><a:bodyPr wrap="none" rtlCol="0"/><a:lstStyle/></a:txDef>'
    const bytes = withDefaults(
      '<a:spDef><a:spPr><a:solidFill><a:srgbClr val="AABBCC"/></a:solidFill></a:spPr>' +
        `<a:bodyPr rtlCol="0" anchor="ctr"/><a:lstStyle/>${STYLE}</a:spDef>${txDef}`,
    )
    const { doc, source } = await importPptx(bytes)
    expect(doc.defaultShape).toEqual({ fill: '#AABBCC' })
    const base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
    doc.defaultShape = { fill: '#112233' }
    const saved = (await savePptxOnto(doc, base)).bytes
    const theme = strFromU8(unzipSync(saved)['ppt/theme/theme1.xml']!)
    expect(theme).toContain(
      '<a:spDef><a:spPr><a:solidFill><a:srgbClr val="112233"/></a:solidFill></a:spPr>' +
        `<a:bodyPr rtlCol="0" anchor="ctr"/><a:lstStyle/>${STYLE}</a:spDef>${txDef}`,
    )
    if (xmllintAvailable()) expect(await validatePptx(saved)).toEqual([])
    expect((await importPptx(saved)).doc.defaultShape).toEqual({ fill: '#112233' })
  })
})
