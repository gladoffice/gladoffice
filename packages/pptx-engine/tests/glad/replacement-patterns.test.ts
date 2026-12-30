// SPDX-License-Identifier: Apache-2.0
// Text a user typed may hold `$'` or `$&`, which String.replace expands in a string replacement.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  addTable,
  editTableCellText,
  mergeTableCells,
  openPptx,
  patchTextElementXml,
  pruneTimingForSpids,
  type Slide,
  type TableElement,
  type TextElement,
} from '../../src/glad'
import { parseSlide } from '../../src/parse'
import { ensureTableStyleXml } from '../../src/table-edit'
import { patchThemeXml } from '../../src/theme-apply'

const TEXT = "Cost $'000 $$"

describe('replacement patterns in user text', () => {
  it.each([
    { kind: 'merge-right', row: 0, col: 0 },
    { kind: 'merge-range', row: 0, col: 0, row2: 1, col2: 1 },
  ] as const)('a merged table cell ($kind)', async (merge) => {
    const opened = await openPptx(
      readFileSync(new URL('../fixtures/01_standard_business.pptx', import.meta.url)),
    )
    const table = addTable(opened, 0, {
      rows: 2,
      cols: 2,
      offset: { x: 914400, y: 914400, cx: 4572000, cy: 1828800 },
    })!
    editTableCellText(table.slide, table.elementId, 0, 1, [{ runs: [{ text: TEXT }] }])
    const merged = mergeTableCells(opened, 0, table.elementId, merge)!
    const el = merged.slide.elements.find((e) => e.id === merged.elementId) as TableElement
    const texts = el.rows[0]![0]!.text!.paragraphs.map((p) => p.runs.map((r) => r.text).join(''))
    expect(texts.filter(Boolean)).toEqual([TEXT])
  })

  it('the font of a run that had no properties', () => {
    const slide = parseSlide({
      path: 'ppt/slides/slide1.xml',
      slideXml:
        '<?xml version="1.0"?><p:sld xmlns:p="p" xmlns:a="a" xmlns:r="r"><p:cSld><p:spTree><p:nvGrpSpPr/><p:grpSpPr/>' +
        '<p:sp><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="100" cy="100"/></a:xfrm></p:spPr>' +
        '<p:txBody><a:bodyPr/><a:p><a:r><a:t>go</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>',
      ctx: {},
    })
    const el = slide.elements[0] as TextElement
    const run = el.text!.paragraphs[0]!.runs[0]!
    run.fontFamily = TEXT
    run.fontImplicit = false
    expect(patchTextElementXml(el, el.anchor.originalXml)).toContain(
      `<a:latin typeface="${TEXT}"/>`,
    )
  })

  it('theme fonts and the colour scheme name', () => {
    const theme =
      '<a:theme><a:clrScheme name="Old"></a:clrScheme><a:majorFont><a:latin typeface="A"/></a:majorFont>' +
      '<a:minorFont><a:latin typeface="B"/></a:minorFont></a:theme>'
    expect(patchThemeXml(theme, { name: TEXT, colors: {}, majorFont: TEXT, minorFont: TEXT })).toBe(
      theme.replace(/"(?:Old|A|B)"/g, () => `"${TEXT}"`),
    )
  })

  it('a sound name in the timing kept when another effect goes', () => {
    const effect = (spid: number, extra = '') =>
      `<p:par><p:cTn id="${spid}"><p:childTnLst><p:set><p:cBhvr><p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl></p:cBhvr></p:set>${extra}</p:childTnLst></p:cTn></p:par>`
    const kept = effect(
      7,
      `<p:audio><p:cMediaNode><p:sndTgt name="${TEXT}"/></p:cMediaNode></p:audio>`,
    )
    const timing = (body: string) =>
      `<p:timing><p:tnLst><p:par><p:cTn id="1"><p:childTnLst>${body}</p:childTnLst></p:cTn></p:par></p:tnLst></p:timing></p:sld>`
    const slide = { bodySuffix: timing(effect(5) + kept), structureDirty: false } as Slide
    expect(pruneTimingForSpids(slide, new Set([5]))).toBe(true)
    expect(slide.bodySuffix).toBe(timing(kept))
  })

  it('a table style name from the file', () => {
    const def = `<a:tblStyle styleId="{X}" styleName="Cost $&amp; $' $$"/>`
    const list = '<a:tblStyleLst xmlns:a="a" def="{Y}"/>'
    expect(ensureTableStyleXml(list, '{X}', def)).toBe(
      `<a:tblStyleLst xmlns:a="a" def="{Y}">${def}</a:tblStyleLst>`,
    )
  })
})
