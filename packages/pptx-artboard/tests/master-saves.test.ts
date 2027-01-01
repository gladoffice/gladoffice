// SPDX-License-Identifier: Apache-2.0
// Slide Master edits over several saves (docs/spec/pptx-mapping.md, Saving a Slide Master edit).
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  createImage,
  createLine,
  createPage,
  createShape,
  masterGraphicsFor,
  propagateMasters,
  type ArtboardDocument,
  type CanvasElement,
  type MasterPage,
  type Page,
  type TextElement,
} from '@gladoffice/artboard/model'
import { groupElements } from '@gladoffice/artboard/utils/arrange'
import { hideBackgroundGraphics } from '@gladoffice/artboard/utils/background'
import { clonePageWithNewIds } from '@gladoffice/artboard/utils/resize'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { importPptx, savePptxOnto, type PptxBase } from '../src/index'
import { twoMasters } from './helpers/two-masters'

const M1 = 'ppt/slideMasters/slideMaster1.xml'
const M2 = 'ppt/slideMasters/slideMaster2.xml'
const L22 = 'ppt/slideLayouts/slideLayout22.xml'
const L21 = 'ppt/slideLayouts/slideLayout21.xml'
const SLIDE2 = 'ppt/slides/slide2.xml'

/** a deck open in the editor: edits of its masters and saves, each onto the file as it was opened */
class Session {
  /** what the last save said it could not write */
  notice: string[] = []
  /** the file, as opened or as the last save wrote it */
  bytes: Uint8Array
  private constructor(
    public doc: ArtboardDocument,
    private base: PptxBase,
  ) {
    this.bytes = base.bytes
  }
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
    const { bytes, notice } = await savePptxOnto(structuredClone(this.doc), this.base)
    this.notice = notice.map((n) => n.kind)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    this.bytes = bytes
    return bytes
  }
  async reopened() {
    return Session.open(await this.save())
  }
  part(path: string) {
    return strFromU8(unzipSync(this.bytes)[path]!)
  }
  master(part: string) {
    return this.doc.masters!.find((m) => this.base.source.masters![m.id]!.part === part)!
  }
}

const png =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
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

  it.each([true, false])(
    'a slide that hides its background graphics hides one its master gets after it had none (in the file: %s)',
    async (inTheFile) => {
      const hiding = {
        [SLIDE2]: (xml: string) => xml.replace('<p:sld ', '<p:sld showMasterSp="0" '),
      }
      let s = await Session.open(twoMasters(inTheFile ? hiding : {}))
      const slide = () => s.doc.pages[1]!
      if (!inTheFile) hideBackgroundGraphics(s.doc, slide(), true)
      s.inMasterView(() => {
        for (const m of s.doc.masters!)
          m.page.elements = m.page.elements.filter((e) => e.type === 'text' && !!e.placeholder)
      })
      expect(slide().elements.some((e) => e.master)).toBe(false)
      // in the same session and after a reopen
      for (const reopen of [false, true]) {
        if (reopen) s = await s.reopened()
        else await s.save()
        expect(s.part(SLIDE2)).toContain('showMasterSp="0"')
        const before = structuredClone(s.doc)
        s.inMasterView(() =>
          s
            .master(M2)
            .page.elements.push(
              createShape({ shapeId: 'rect', x: 5, y: 5, width: 100, height: 33 }),
            ),
        )
        expect(xs(slide().elements)).toEqual([])
        s.doc = before
      }
      s.inMasterView(() =>
        s
          .master(M2)
          .page.elements.push(createShape({ shapeId: 'rect', x: 5, y: 5, width: 100, height: 33 })),
      )
      s = await s.reopened()
      expect(s.part(SLIDE2)).toContain('showMasterSp="0"')
      hideBackgroundGraphics(s.doc, slide(), false)
      expect(xs(slide().elements)).toEqual([5])
      s = await s.reopened()
      expect(s.part(SLIDE2)).not.toContain('showMasterSp')
      expect(slide().hidesGraphics).toBeUndefined()
      expect(xs(slide().elements)).toEqual([5])
    },
    90_000,
  )

  it('two slides on one layout that show their graphics again in one save each show them once', async () => {
    const s = await Session.open(twoMasters())
    const at = s.doc.pages.length
    s.doc.pages.push(clonePageWithNewIds(s.doc.pages[1]!))
    for (const i of [1, at]) hideBackgroundGraphics(s.doc, s.doc.pages[i]!, true)
    const hidden = await s.reopened()
    for (const i of [1, at]) {
      expect(xs(hidden.doc.pages[i]!.elements)).toEqual([])
      hideBackgroundGraphics(hidden.doc, hidden.doc.pages[i]!, false)
    }
    const shown = await hidden.reopened()
    for (const i of [1, at]) {
      const { elements, hidesGraphics } = shown.doc.pages[i]!
      expect(xs(elements)).toEqual([60])
      expect(elements.filter(isLogo).every((e) => e.master)).toBe(true)
      expect(hidesGraphics).toBeUndefined()
    }
  }, 90_000)

  it('a slide on no layout that shows its graphics again shows none the file’s layout has', async () => {
    const s = await Session.open(twoMasters())
    const page: Page = { ...createPage(), hidesGraphics: true }
    s.doc.pages.push(page)
    await s.save()
    hideBackgroundGraphics(s.doc, page, false)
    expect(xs(page.elements)).toEqual([])
    expect(xs((await s.reopened()).doc.pages.at(-1)!.elements)).toEqual([])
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

  it('a picture background a layout got and lost leaves no picture in the file', async () => {
    const s = await Session.open(twoMasters())
    const media = () => Object.keys(unzipSync(s.bytes)).filter((p) => /^ppt\/media\/./.test(p))
    const was = media()
    const before = structuredClone(s.doc)
    s.inMasterView(() => (s.master(L22).page.backgroundImage = { src: png, mode: 'fill' }))
    await s.save()
    expect(media()).toHaveLength(was.length + 1)
    s.doc = before
    await s.save()
    expect(media()).toEqual(was)
  })

  it('a picture that cannot be shown, or does not load, leaves the master’s own where the page has it', async () => {
    const s = await Session.open(twoMasters())
    s.inMasterView(() =>
      s
        .master(M2)
        .page.elements.push(createImage({ src: png, x: 220, y: 300, width: 80, height: 60 })),
    )
    const again = await s.reopened()
    const pictures = (x: Session) => x.master(M2).page.elements.filter((e) => e.type === 'image')
    for (const src of ['', 'blob:gone']) {
      again.inMasterView(() => Object.assign(pictures(again)[0]!, { src, radius: 30, x: 500 }))
      await again.save()
      expect(again.notice).toContain('image-source')
      expect(again.part(M2)).toContain('<p:pic>')
    }
    again.inMasterView(() => (pictures(again)[0]!.x = 560))
    const last = pictures(await again.reopened())
    expect(last.map((e) => Math.round(e.x))).toEqual([560])
  })

  it('a placeholder comes back when a shape has its number by then', async () => {
    const s = await Session.open(twoMasters())
    const before = structuredClone(s.doc)
    const isNumber = (e: CanvasElement) => e.type === 'text' && e.field === 'slide-number'
    s.inMasterView(() => {
      const { page } = s.master(L21)
      page.elements = page.elements.filter((e) => !isNumber(e))
    })
    await s.save()
    const box = createShape({ shapeId: 'rect', x: 5, y: 5, width: 33, height: 33 })
    s.inMasterView(() => s.master(L21).page.elements.push(box))
    await s.save()
    const both = structuredClone(before)
    both.masters!.find((m) => m.id === s.master(L21).id)!.page.elements.push(box)
    s.doc = both
    await s.save()
    const { elements } = (await Session.open(s.bytes)).master(L21).page
    expect(elements.filter(isNumber)).toHaveLength(1)
    expect(elements.filter((e) => Math.round(e.width) === 33)).toHaveLength(1)
  })

  it('a new shape keeps its link, and a connector its shapes', async () => {
    const s = await Session.open(twoMasters())
    s.inMasterView(() => {
      const a = createShape({ shapeId: 'rect', x: 100, y: 300, width: 40, height: 40 })
      const b = createShape({ shapeId: 'rect', x: 300, y: 300, width: 40, height: 40 })
      const line = createLine({ x: 140, y: 320, width: 160, height: 0 })
      line.connector = {
        ...line.connector,
        kind: 'straight',
        start: { id: a.id, site: 0 },
        end: { id: b.id, site: 0 },
      }
      s.master(M2).page.elements.push({ ...a, link: { url: 'https://example.com/' } }, b, line)
    })
    await s.save()
    expect(s.part(M2)).toContain('<a:hlinkClick')
    expect(s.part('ppt/slideMasters/_rels/slideMaster2.xml.rels')).toContain('https://example.com/')
    expect(s.part(M2)).toMatch(/<a:stCxn [^>]*>\s*<a:endCxn /)
  })

  it('a layout added to a deck whose second master changed shows its own master’s logo', async () => {
    const s = await Session.open(twoMasters())
    s.inMasterView(() => (logos(s.master(M2).page.elements)[0]!.x = 360))
    const { masters } = s.doc
    const like = masters!.at(-1)!
    const page = { ...structuredClone(like.page), id: 'added', elements: [] }
    masters!.push({ id: 'added', kind: 'layout', name: 'Quote', layout: 'custom-1', page })
    const slide = s.doc.pages[0]!
    slide.elements = [
      ...masterGraphicsFor(s.doc, 'custom-1')!,
      ...slide.elements.filter((e) => !e.master),
    ]
    slide.layout = 'custom-1'
    expect(xs((await s.reopened()).doc.pages[0]!.elements)).toEqual([360])
  })

  it('a logo moved away and back between saves stays the master’s on its slides', async () => {
    const s = await Session.open(twoMasters())
    for (const x of [500, 60]) s.inMasterView(() => (logos(s.master(M2).page.elements)[0]!.x = x))
    const again = await s.reopened()
    expect(again.part(SLIDE2)).not.toContain('showMasterSp')
    again.inMasterView(() => (logos(again.master(M2).page.elements)[0]!.x = 660))
    expect(xs(again.doc.pages[1]!.elements)).toEqual([660])
  })

  it('a footer the master shows stays when its logo moves, and moves with its box', async () => {
    const shown = (xml: string) =>
      xml
        .replace('<p:txStyles>', '<p:hf sldNum="1" hdr="0" ftr="1" dt="0"/><p:txStyles>')
        .replace(
          /(<p:ph type="ftr"[\s\S]*?<p:txBody>[\s\S]*?)<a:p>[\s\S]*?<\/p:txBody>/,
          '$1<a:p><a:r><a:rPr lang="en-US"/><a:t>Confidential</a:t></a:r></a:p></p:txBody>',
        )
    const s = await Session.open(twoMasters({ [M2]: shown, [L22]: shown }))
    const footers = () =>
      s.doc.pages[1]!.elements.filter((e) => e.type === 'text' && e.text === 'Confidential')
    expect(footers()).toHaveLength(1)
    s.inMasterView(() => (logos(s.master(M2).page.elements)[0]!.x = 360))
    expect(footers()).toHaveLength(1)
    s.inMasterView(() => {
      for (const part of [M2, L22])
        for (const e of s.master(part).page.elements)
          if (e.type === 'text' && (e.footer === 'text' || e.footer === 'number')) e.y = 11
    })
    expect(footers().map((e) => e.y)).toEqual([11])
    expect(numbers(s.doc.pages[1]!.elements).map((e) => e.y)).toEqual([11])
    const again = await s.reopened()
    expect(again.part(SLIDE2)).not.toContain('showMasterSp')
    const texts = again.doc.pages[1]!.elements.filter((e) => e.type === 'text' && e.footer)
    expect(texts.map((e) => [e.master, Math.round(e.y)])).toEqual([
      [true, 11],
      [true, 11],
    ])
  })

  it('a picture and a shape deleted from a master in two saves come back in their places in one undo', async () => {
    const s = await Session.open(twoMasters())
    s.inMasterView(() =>
      s
        .master(M2)
        .page.elements.push(
          createImage({ src: png, x: 220, y: 300, width: 80, height: 60 }),
          createShape({ shapeId: 'rect', x: 5, y: 5, width: 33, height: 33 }),
        ),
    )
    const next = await s.reopened()
    const before = structuredClone(next.doc)
    const look = (x: Session) =>
      x.master(M2).page.elements.map((e) => [e.type, Math.round(e.x), Math.round(e.width)])
    const was = look(next)
    for (const gone of [(e: CanvasElement) => e.type === 'image', isLogo]) {
      next.inMasterView(() => {
        const { page } = next.master(M2)
        page.elements = page.elements.filter((e) => !gone(e))
      })
      await next.save()
    }
    next.doc = before
    expect(look(await next.reopened())).toEqual(was)
  })

  it('a copy of a logo, sent to the back and saved, stays there when the logo itself goes', async () => {
    const s = await Session.open(twoMasters())
    s.inMasterView(() => {
      const { page } = s.master(M2)
      page.elements.unshift({ ...structuredClone(logos(page.elements)[0]!), id: 'copy', x: 360 })
    })
    await s.save()
    s.inMasterView(() => {
      const { page } = s.master(M2)
      page.elements = page.elements.filter((e) => !isLogo(e) || e.id === 'copy')
    })
    const again = await s.reopened()
    expect(xs(again.master(M2).page.elements)).toEqual([360])
    expect(isLogo(again.master(M2).page.elements[0]!)).toBe(true)
    expect(xs(again.doc.pages[1]!.elements)).toEqual([360])
  })

  it('two master shapes grouped, saved, moved, and ungrouped by an undo are there once', async () => {
    const s = await Session.open(twoMasters())
    s.inMasterView(() =>
      s
        .master(M2)
        .page.elements.push(createShape({ shapeId: 'rect', x: 300, y: 60, width: 33, height: 33 })),
    )
    await s.save()
    const before = structuredClone(s.doc)
    s.inMasterView(() => {
      const { page } = s.master(M2)
      const ids = page.elements
        .filter((e) => e.type === 'shape' && [33, 100].includes(Math.round(e.width)))
        .map((e) => e.id)
      expect(groupElements(page, ids, 'both')).toBe(true)
    })
    await s.save()
    s.inMasterView(() => {
      for (const e of s.master(M2).page.elements) if (e.id === 'both') e.x += 100
    })
    const moved = (await s.reopened()).master(M2).page.elements.filter((e) => e.type === 'group')
    expect(moved).toHaveLength(1)
    s.doc = before
    const { elements } = (await s.reopened()).master(M2).page
    const shapes = elements.filter((e) => e.type === 'shape' || e.type === 'group')
    expect(shapes.map((e) => [e.type, Math.round(e.x)])).toEqual([
      ['shape', 60],
      ['shape', 300],
    ])
  })

  it('a logo in a layout and in its master, changed in one save, is each part’s own', async () => {
    const s = await Session.open(twoMasters())
    s.inMasterView(() => {
      const logo = logos(s.master(M2).page.elements)[0]!
      s.master(L22).page.elements.push({ ...structuredClone(logo), id: 'own', x: 500 })
    })
    await s.save()
    s.inMasterView(() => {
      logos(s.master(M2).page.elements)[0]!.x = 260
      logos(s.master(L22).page.elements)[0]!.x = 560
    })
    const again = await s.reopened()
    expect(xs(again.doc.pages[1]!.elements).sort()).toEqual([260, 560])
    expect(again.part(SLIDE2)).not.toContain('showMasterSp')
  })
})
