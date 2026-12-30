// SPDX-License-Identifier: Apache-2.0
// Slide Master edits over several saves (docs/spec/pptx-mapping.md, Saving a Slide Master edit).
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  createShape,
  masterGraphicsFor,
  propagateMasters,
  type ArtboardDocument,
  type CanvasElement,
  type MasterPage,
  type TextElement,
} from '@gladoffice/artboard/model'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { importPptx, savePptxOnto, type PptxBase } from '../src/index'
import { twoMasters } from './helpers/two-masters'

const M1 = 'ppt/slideMasters/slideMaster1.xml'
const M2 = 'ppt/slideMasters/slideMaster2.xml'
const L22 = 'ppt/slideLayouts/slideLayout22.xml'
const L21 = 'ppt/slideLayouts/slideLayout21.xml'
const SLIDE2 = 'ppt/slides/slide2.xml'

/** a deck open in the editor: edits of its masters and saves, one after another */
class Session {
  private constructor(
    public doc: ArtboardDocument,
    public base: PptxBase,
  ) {}
  static async open(bytes: Uint8Array) {
    const { doc, source } = await importPptx(bytes)
    return new Session(doc, { bytes, source, snapshot: structuredClone(doc) })
  }
  /** Slide Master view opened, `edit`, closed */
  inMasterView(edit: (masters: MasterPage[]) => void) {
    const before = structuredClone(this.doc.masters!)
    edit(this.doc.masters!)
    propagateMasters(this.doc, before)
  }
  async save() {
    const { bytes, source } = await savePptxOnto(this.doc, this.base)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    this.base = { bytes, source, snapshot: structuredClone(this.doc) }
    return bytes
  }
  async reopened() {
    return Session.open(await this.save())
  }
  part(path: string) {
    return strFromU8(unzipSync(this.base.bytes)[path]!)
  }
  master(part: string) {
    return this.doc.masters!.find((m) => this.base.source.masters![m.id]!.part === part)!
  }
}

const isLogo = (e: CanvasElement) => e.type === 'shape' && Math.round(e.width) === 100
const logos = (els: CanvasElement[]) => els.filter((e) => isLogo(e) && !e.hidden)
const xs = (els: CanvasElement[]) => logos(els).map((e) => Math.round(e.x))
const numbers = (els: CanvasElement[]) =>
  els.filter((e): e is TextElement => e.type === 'text' && !!(e.field || e.footer === 'number'))

describe('a Slide Master edit saved, then edited again', () => {
  it('a shape added to a layout and deleted comes back into the file when that is undone after a save', async () => {
    const s = await Session.open(twoMasters())
    s.inMasterView(() => {
      const badge = createShape({ shapeId: 'rect', x: 500, y: 500, width: 90, height: 40 })
      s.master(L21).page.elements.push({ ...badge, name: 'Badge' })
    })
    const next = await s.reopened()
    const badges = (x: Session) =>
      x.master(L21).page.elements.filter((e) => Math.round(e.width) === 90)
    expect(badges(next)).toHaveLength(1)
    const before = structuredClone(next.doc)
    next.inMasterView(() => {
      const { page } = next.master(L21)
      page.elements = page.elements.filter((e) => Math.round(e.width) !== 90)
    })
    expect(badges(await next.reopened())).toHaveLength(0)
    next.doc = before
    expect(badges(await next.reopened())).toHaveLength(1)
  })

  it('a deleted placeholder and a deleted logo come back as the file had them', async () => {
    const s = await Session.open(twoMasters())
    const before = structuredClone(s.doc)
    const [layout, master] = [s.part(L22), s.part(M2)]
    s.inMasterView(() => {
      for (const part of [L22, M2]) {
        const { page } = s.master(part)
        page.elements = page.elements.filter(
          (e) => !isLogo(e) && !(e.type === 'text' && e.placeholder === 'title'),
        )
      }
    })
    await s.save()
    expect(s.part(L22)).not.toContain('type="title"')
    expect(s.part(M2)).not.toContain('"Logo"')
    s.doc = before
    await s.save()
    const shapes = (xml: string) => xml.match(/<p:sp>[\s\S]*?<\/p:sp>/g)
    expect(shapes(s.part(L22))).toEqual(shapes(layout))
    expect(shapes(s.part(M2))).toEqual(shapes(master))
    expect(xs(s.doc.pages[1]!.elements)).toEqual([60])
    expect(s.part(SLIDE2)).not.toContain('showMasterSp')
  })

  it('a logo moved twice, with a save and a reopen between, is on its slides once', async () => {
    const s = await Session.open(twoMasters())
    s.inMasterView(() => (logos(s.master(M2).page.elements)[0]!.x = 360))
    const again = await s.reopened()
    expect(again.part(SLIDE2)).not.toContain('showMasterSp')
    expect(xs(again.doc.pages[1]!.elements)).toEqual([360])
    again.inMasterView(() => (logos(again.master(M2).page.elements)[0]!.x = 660))
    expect(xs(again.doc.pages[1]!.elements)).toEqual([660])
    const last = await again.reopened()
    expect(xs(last.doc.pages[1]!.elements)).toEqual([660])
    expect(xs(last.doc.pages[0]!.elements)).toEqual([60])
  })

  it('a logo given another colour, and a shape added, are the master’s own in the file', async () => {
    const s = await Session.open(twoMasters())
    s.inMasterView(() => {
      const { page } = s.master(M2)
      Object.assign(logos(page.elements)[0]!, { fill: '#00aa00' })
      page.elements.push(createShape({ shapeId: 'rect', x: 5, y: 5, width: 33, height: 33 }))
    })
    const again = await s.reopened()
    expect(again.part(M2)).toMatch(/00AA00/i)
    expect(again.part(SLIDE2)).not.toContain('showMasterSp')
    const drawn = again.doc.pages[1]!.elements.filter((e) => e.type === 'shape')
    expect(drawn.map((e) => [e.master, Math.round(e.width)])).toEqual([
      [true, 100],
      [true, 33],
    ])
  })

  it('a slide that hides its background graphics keeps them hidden until it shows them', async () => {
    const s = await Session.open(
      twoMasters({ [SLIDE2]: (xml) => xml.replace('<p:sld ', '<p:sld showMasterSp="0" ') }),
    )
    s.inMasterView(() => (logos(s.master(M2).page.elements)[0]!.x = 360))
    expect(xs(s.doc.pages[1]!.elements)).toEqual([])
    const again = await s.reopened()
    expect(again.part(SLIDE2)).toContain('showMasterSp="0"')
    expect(xs(again.doc.pages[1]!.elements)).toEqual([])
    for (const e of s.doc.pages[1]!.elements) if (e.master) delete e.hidden
    expect(xs((await s.reopened()).doc.pages[1]!.elements)).toEqual([360])
  })

  it('a slide number the master shows stays on its slides', async () => {
    const s = await Session.open(
      twoMasters({
        [M2]: (xml) =>
          xml.replace('<p:txStyles>', '<p:hf sldNum="1" hdr="0" ftr="0" dt="0"/><p:txStyles>'),
      }),
    )
    const was = structuredClone(numbers(s.doc.pages[1]!.elements))
    expect(was.map((e) => e.text)).toEqual(['2'])
    s.inMasterView(() => (logos(s.master(M2).page.elements)[0]!.x = 360))
    expect(numbers(s.doc.pages[1]!.elements)).toEqual(was)
    const again = await s.reopened()
    const now = numbers(again.doc.pages[1]!.elements)
    expect(now.map((e) => [e.text, Math.round(e.x)])).toEqual([['2', Math.round(was[0]!.x)]])
    expect(again.part(SLIDE2)).not.toContain('showMasterSp')
  })

  it('a slide put on another master’s layout shows that one’s logo once', async () => {
    const s = await Session.open(twoMasters())
    s.inMasterView(() => {
      const { page } = s.master(M1)
      page.elements = page.elements.filter((e) => !isLogo(e))
    })
    const page = s.doc.pages[0]!
    page.layout = L21
    page.elements = [...masterGraphicsFor(s.doc, L21)!, ...page.elements.filter((e) => !e.master)]
    expect(xs(page.elements)).toEqual([60])
    const again = await s.reopened()
    expect(again.part('ppt/slides/slide1.xml')).not.toContain('showMasterSp')
    expect(xs(again.doc.pages[0]!.elements)).toEqual([60])
    expect(again.doc.pages[0]!.elements.filter(isLogo).every((e) => e.master)).toBe(true)
  })

  it('a layout and a slide without a background of their own follow their master’s, save after save', async () => {
    const s = await Session.open(twoMasters())
    const paint = (x: Session, colour: string) =>
      x.inMasterView(() => (x.master(M2).page.background = colour))
    paint(s, '#00ff00')
    const again = await s.reopened()
    expect(again.part(L22)).not.toContain('<p:bg>')
    expect(again.part(SLIDE2)).not.toContain('<p:bg>')
    expect(again.doc.pages[1]!.background).toBe('#00ff00')
    paint(again, '#ff0000')
    expect(again.doc.pages[1]!.background).toBe('#ff0000')
    expect((await again.reopened()).doc.pages[1]!.background).toBe('#ff0000')
  })

  it('a background a layout got, undone after a save, goes from its part', async () => {
    const s = await Session.open(twoMasters())
    const before = structuredClone(s.doc)
    s.inMasterView(() => (s.master(L22).page.background = '#0000ff'))
    await s.save()
    expect(s.part(L22)).toContain('<p:bg>')
    s.doc = before
    await s.save()
    expect(s.part(L22)).not.toContain('<p:bg>')
  })
})
