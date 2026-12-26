// SPDX-License-Identifier: Apache-2.0
// A table in a group that is drawn at another scale leaves it at the size it was drawn: its
// columns and rows, not only its frame (docs/spec/pptx-mapping.md, Groups).
import { expect, it } from 'vitest'
import {
  appendRawElements,
  createBlankPptx,
  deleteGroupMember,
  dissolveLoneMemberGroup,
  openPptx,
  savePptx,
  ungroupElement,
  type GroupElement,
  type OpenedPptx,
  type TableElement,
} from '../src/index'

const cell = '<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p/></a:txBody><a:tcPr/></a:tc>'
const row = (h: number) => `<a:tr h="${h}">${cell}${cell}</a:tr>`
const TABLE =
  '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="21" name="T"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>' +
  '<p:xfrm><a:off x="0" y="0"/><a:ext cx="3000000" cy="1000000"/></p:xfrm><a:graphic>' +
  '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/>' +
  '<a:tblGrid><a:gridCol w="1000000"/><a:gridCol w="2000000"><a:extLst/></a:gridCol></a:tblGrid>' +
  `${row(400000)}${row(600000)}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`
const SHAPE =
  '<p:sp><p:nvSpPr><p:cNvPr id="22" name="S"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm>' +
  '<a:off x="3000000" y="1000000"/><a:ext cx="1000000" cy="1000000"/></a:xfrm>' +
  '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:sp>'
/** drawn at half its width and twice its height */
const GROUP =
  '<p:grpSp><p:nvGrpSpPr><p:cNvPr id="20" name="G"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr>' +
  '<a:xfrm><a:off x="500000" y="500000"/><a:ext cx="2000000" cy="4000000"/>' +
  `<a:chOff x="0" y="0"/><a:chExt cx="4000000" cy="2000000"/></a:xfrm></p:grpSpPr>${TABLE}${SHAPE}</p:grpSp>`

const leaves: [string, (opened: OpenedPptx, group: GroupElement) => unknown][] = [
  ['ungrouped', (opened, group) => ungroupElement(opened, 0, group.id)],
  [
    'left alone in its group',
    (opened, group) => {
      const shape = group.children.find((c) => c.name === 'S')!
      expect(deleteGroupMember(opened, opened.deck.slides[0]!, group.id, shape.id)).toBe(true)
      return dissolveLoneMemberGroup(opened, 0, group.id)
    },
  ],
]
for (const [name, leave] of leaves)
  it(`a table ${name} keeps the column widths and row heights the scaled group gave it`, async () => {
    const opened = await openPptx(await createBlankPptx())
    const { slide } = appendRawElements(opened, 0, [GROUP])!
    expect(leave(opened, slide.elements.at(-1) as GroupElement)).toBeTruthy()
    const saved = await openPptx(await savePptx(opened))
    const table = saved.deck.slides[0]!.elements.find((e) => e.type === 'table') as TableElement
    expect(table.transform.offset).toMatchObject({ cx: 1500000, cy: 2000000 })
    expect(table.colWidths).toEqual([500000, 1000000])
    expect(table.rowHeights).toEqual([800000, 1200000])
  })
