// SPDX-License-Identifier: Apache-2.0
// The layout ops of a deck's package (docs/spec/ai.md, Masters and layouts of a .pptx).
import { describe, it, expect } from 'vitest'
import {
  createBlankPptx,
  listSlideLayouts,
  openPptx,
  parseMasterPart,
  savePptx,
} from '@gladoffice/pptx-engine'
import { runTxn } from '../../src/ops/executor'
import '../../src/ops/index'

const names = (opened: Awaited<ReturnType<typeof openPptx>>) =>
  listSlideLayouts(opened.archive).map((l) => [l.path, l.name])

describe('layout ops on a pptx', () => {
  it('addLayout renameLayout and removeLayout change the layouts of a pptx', async () => {
    const opened = await openPptx(await createBlankPptx())
    const [first] = listSlideLayouts(opened.archive)
    const added = runTxn(opened, { ops: [{ op: 'addLayout', copy: 0, name: 'Quote' }] })
    expect(added.applied).toBe(true)
    const path = 'ppt/slideLayouts/slideLayout2.xml'
    expect(names(opened)).toEqual([
      [first!.path, first!.name],
      [path, 'Quote'],
    ])

    const renamed = runTxn(opened, { ops: [{ op: 'renameLayout', layout: path, name: 'Agenda' }] })
    expect(renamed.applied).toBe(true)
    // the new layout is a working part: it survives a save and takes slides and element edits
    const reopened = await openPptx(await savePptx(opened))
    expect(names(reopened)).toEqual([
      [first!.path, first!.name],
      [path, 'Agenda'],
    ])
    expect(parseMasterPart(reopened.archive, path)).not.toBeNull()
    const used = runTxn(reopened, { ops: [{ op: 'addSlideWithLayout', layout: 'Agenda' }] })
    expect(used.applied).toBe(true)
    const slide = reopened.deck.slides.at(-1)!
    expect([...reopened.archive.readRels(slide.path).values()].map((r) => r.target)).toContain(
      '../slideLayouts/slideLayout2.xml',
    )

    const clash = runTxn(reopened, { ops: [{ op: 'renameLayout', layout: 0, name: 'agenda' }] })
    expect(clash.applied).toBe(false)
    expect(clash.failures?.[0]?.error).toMatch(/another layout is named "Agenda"/)
    expect(
      runTxn(reopened, { ops: [{ op: 'renameLayout', layout: path, name: 'Agenda' }] }).applied,
    ).toBe(true)
    expect(
      reopened.archive
        .readText(path)!
        .match(/<p:cSld\b[^>]*>/)![0]
        .match(/\sname=/g),
    ).toHaveLength(1)
  })

  it('keeps replacement patterns in a layout name as text', async () => {
    const opened = await openPptx(await createBlankPptx())
    const name = "Cost $'000 $2"
    expect(runTxn(opened, { ops: [{ op: 'renameLayout', layout: 0, name }] }).applied).toBe(true)
    const reopened = await openPptx(await savePptx(opened))
    expect(names(reopened)[0]![1]).toBe(name)
    expect(reopened.archive.readText(names(reopened)[0]![0])!.match(/<p:cSld\b/g)).toHaveLength(1)
  })

  it('renameLayout then a target.part edit of that layout in one batch keeps both', async () => {
    const opened = await openPptx(await createBlankPptx())
    const path = 'ppt/slideLayouts/slideLayout1.xml'
    const box =
      '<p:sp><p:nvSpPr><p:cNvPr id="7" name="Box"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:sp>'
    const xml = opened.archive.readText(path)!.replace('</p:spTree>', `${box}</p:spTree>`)
    opened.archive.entries.set(path, new TextEncoder().encode(xml))
    const result = runTxn(opened, {
      ops: [
        { op: 'renameLayout', layout: path, name: 'Agenda' },
        { op: 'deleteElement', target: { part: path, el: 'e_7' } },
      ],
    })
    expect(result.failures ?? []).toEqual([])
    expect(result.applied).toBe(true)
    expect(names(opened)).toEqual([[path, 'Agenda']])
    expect(parseMasterPart(opened.archive, path)!.elements).toHaveLength(0)
  })

  it('removeLayout then a target.part edit of that layout is refused, not written back', async () => {
    const opened = await openPptx(await createBlankPptx())
    const box =
      '<p:sp><p:nvSpPr><p:cNvPr id="7" name="Box"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr/></p:sp>'
    const first = 'ppt/slideLayouts/slideLayout1.xml'
    const xml = opened.archive.readText(first)!.replace('</p:spTree>', `${box}</p:spTree>`)
    opened.archive.entries.set(first, new TextEncoder().encode(xml))
    expect(runTxn(opened, { ops: [{ op: 'addLayout', copy: 0, name: 'Spare' }] }).applied).toBe(
      true,
    )
    const spare = 'ppt/slideLayouts/slideLayout2.xml'
    const result = runTxn(opened, {
      isolation: 'best-effort',
      ops: [
        { op: 'removeLayout', layout: spare },
        { op: 'deleteElement', target: { part: spare, el: 'e_7' } },
      ],
    })
    expect(result.failures?.map((f) => f.error)).toEqual([
      expect.stringMatching(/no master\/layout part/),
    ])
    expect(opened.archive.has(spare)).toBe(false)
  })

  it("removeLayout refuses a layout slides are on and a master's last layout", async () => {
    const opened = await openPptx(await createBlankPptx())
    const onSlide = runTxn(opened, { ops: [{ op: 'removeLayout', layout: 0 }] })
    expect(onSlide.applied).toBe(false)
    expect(onSlide.failures?.[0]?.error).toMatch(/slides 0 are on/)

    runTxn(opened, { ops: [{ op: 'addLayout', copy: 0, name: 'Spare' }] })
    const removed = runTxn(opened, { ops: [{ op: 'removeLayout', layout: 'Spare' }] })
    expect(removed.applied).toBe(true)
    expect(listSlideLayouts(opened.archive)).toHaveLength(1)
    const reopened = await openPptx(await savePptx(opened))
    expect(listSlideLayouts(reopened.archive)).toHaveLength(1)
    const master = reopened.archive.readText('ppt/slideMasters/slideMaster1.xml')!
    expect(master.match(/<p:sldLayoutId\b/g)).toHaveLength(1)
    expect(reopened.archive.readText('[Content_Types].xml')).not.toContain('slideLayout2.xml')

    // a deck keeps at least one slide, so its slide is moved off the layout by hand
    const rels = 'ppt/slides/_rels/slide1.xml.rels'
    const xml = opened.archive.readText(rels)!.replace(/slideLayout1\.xml/, 'slideLayout9.xml')
    opened.archive.entries.set(rels, new TextEncoder().encode(xml))
    const last = runTxn(opened, { ops: [{ op: 'removeLayout', layout: 0 }] })
    expect(last.applied).toBe(false)
    expect(last.failures?.[0]?.error).toMatch(/last layout/)
  })
})
