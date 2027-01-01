// SPDX-License-Identifier: Apache-2.0
// Saving onto the original (docs/spec/pptx-mapping.md): new and duplicated slides, shapes
// added next to groups, and a deck saved by PowerPoint with no slides.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  createDocument,
  createImage,
  createPage,
  createShape,
  createTable,
  createText,
  masterGraphicsFor,
  uid,
  type CanvasElement,
  type Page,
  type TextElement,
} from '@gladoffice/artboard/model'
import { readGlad, writeGlad } from '@gladoffice/artboard/export/glad-package'
import { applyDesignOpsInPlace } from '@gladoffice/artboard/agent/design-ops'
import {
  clonePageMappingIds,
  clonePageWithNewIds,
  copiedIds,
} from '@gladoffice/artboard/utils/resize'
import {
  createBlankPptx,
  getSlideAdvanceTime,
  resolveTarget,
  openPptx,
} from '@gladoffice/pptx-engine'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { writeSlideSettings } from '../src/export'
import { importPptx, savePptxOnto, type PptxBase } from '../src/index'

const repo = resolve(import.meta.dirname, '../../..')
const fixture = () =>
  unzipSync(
    new Uint8Array(
      readFileSync(resolve(repo, 'packages/pptx-engine/tests/fixtures/01_standard_business.pptx')),
    ),
  )
const edit = (zip: Record<string, Uint8Array>, name: string, change: (xml: string) => string) => {
  zip[name] = strToU8(change(strFromU8(zip[name]!)))
}
async function load(bytes: Uint8Array) {
  const { doc, source } = await importPptx(bytes)
  return { doc, base: { bytes, source, snapshot: structuredClone(doc) } as PptxBase }
}
const rect = (id: number, name: string, x: number, color: string) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>` +
  `<p:spPr><a:xfrm><a:off x="${x}" y="100000"/><a:ext cx="500000" cy="300000"/></a:xfrm>` +
  `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></p:spPr></p:sp>`

describe('saving new slides onto the original', () => {
  it('writes immediate advance only when a slide specifies it', async () => {
    const opened = await openPptx(await createBlankPptx())
    const doc = createDocument({ width: 960, height: 540 })
    const page = doc.pages[0]!
    writeSlideSettings(opened, 0, doc, page, [], [])
    expect(getSlideAdvanceTime(opened.deck.slides[0]!)).toBeNull()
    page.advanceAfter = 0
    writeSlideSettings(opened, 0, doc, page, [], [])
    expect(getSlideAdvanceTime(opened.deck.slides[0]!)).toBe(0)
  })

  it('a new slide keeps its links, playback settings and notes, with notices in playback order', async () => {
    const { doc, base } = await load(zipSync(fixture()))
    const page = createPage()
    const index = doc.pages.push(page) - 1
    const image = createImage({ x: 200, y: 150, width: 900, height: 600, src: '' })
    image.link = { page: doc.pages[0]!.id }
    image.animation = { effect: 'rise', duration: 500, delay: 0, trigger: 'click', order: 0 }
    page.elements.push(image)
    page.camera = { move: 'push-in' }
    page.transition = { effect: 'checkerboard', duration: 900 }
    page.advanceAfter = 1500
    page.hidden = true
    page.notes = 'Return to the opening slide'

    const { bytes, notice } = await savePptxOnto(doc, base)
    expect(notice).toEqual(
      ['push-in', 'rise', 'checkerboard'].map((element) => ({
        page: index,
        kind: 'animation-effect',
        element,
      })),
    )
    const back = (await importPptx(bytes)).doc
    expect(back.pages[index]).toMatchObject({
      notes: page.notes,
      hidden: true,
      advanceAfter: 1500,
      transition: { effect: 'dissolve' },
    })
    expect(back.pages[index]!.elements).toContainEqual(
      expect.objectContaining({
        link: { page: back.pages[0]!.id },
        animation: expect.objectContaining({ effect: 'fade' }),
      }),
    )
  })

  it('a duplicated slide leaves master graphics to the master, save after save', async () => {
    const zip = fixture()
    edit(zip, 'ppt/slideMasters/slideMaster1.xml', (xml) =>
      xml.replace('</p:grpSpPr>', `</p:grpSpPr>${rect(99, 'Logo', 100000, 'FF0000')}`),
    )
    const { doc, base } = await load(zipSync(zip))
    expect(doc.pages[1]!.elements.some((e) => e.master)).toBe(true)
    // what Duplicate Slide does: a deep copy with new ids, master graphics included
    const copy = structuredClone(doc.pages[1]!)
    copy.id = uid()
    const reId = (els: CanvasElement[]) =>
      els.forEach((e) => {
        e.id = uid()
        if (e.type === 'group') reId(e.children)
      })
    reId(copy.elements)
    // unlocked, they are still the master's (a .pptx has no lock)
    for (const e of copy.elements) if (e.master) e.locked = false
    doc.pages.splice(2, 0, copy)
    const logos = async (bytes: Uint8Array) => {
      const slide = (await openPptx(bytes)).deck.slides[2]!
      const xml = strFromU8(unzipSync(bytes)[slide.path]!)
      return { own: (xml.match(/FF0000/g) ?? []).length, hidden: /showMasterSp="0"/.test(xml) }
    }
    const first = await savePptxOnto(doc, base)
    expect(await logos(first.bytes)).toEqual({ own: 0, hidden: false })
    expect(Object.values(first.source.pages[copy.id]!.elements)).toContain('decoration')
    // the next save starts from the first one and still leaves them to the master
    copy.elements.push(createShape({ shapeId: 'rect', fill: '#00ff00', x: 10, y: 10 }))
    const second = await savePptxOnto(doc, {
      bytes: first.bytes,
      source: first.source,
      snapshot: (() => {
        const before = structuredClone(doc)
        before.pages[2]!.elements.pop()
        return before
      })(),
    })
    expect(await logos(second.bytes)).toEqual({ own: 0, hidden: false })
  })

  it('a slide pasted with Keep Source Formatting keeps its own master graphics, save after save', async () => {
    const deck = (color: string | null) => {
      const zip = fixture()
      if (color)
        edit(zip, 'ppt/slideMasters/slideMaster1.xml', (xml) =>
          xml.replace('</p:grpSpPr>', `</p:grpSpPr>${rect(99, 'Logo', 100000, color)}`),
        )
      return load(zipSync(zip))
    }
    const { doc, base } = await deck('FF0000')
    const blue = (await deck('0000FF')).doc
    const plain = (await deck(null)).doc
    // what Keep Source Formatting pastes: the other deck's slide with its master graphics
    const paste = (page: (typeof doc.pages)[number]) => {
      const copy = structuredClone(page)
      copy.id = uid()
      delete copy.layout
      const reId = (els: CanvasElement[]) =>
        els.forEach((e) => {
          e.id = uid()
          if (e.type === 'group') reId(e.children)
        })
      reId(copy.elements)
      return copy
    }
    expect(blue.pages[1]!.elements.some((e) => e.master)).toBe(true)
    const fromBlue = paste(blue.pages[1]!)
    const fromPlain = paste(plain.pages[1]!)
    doc.pages.splice(2, 0, fromBlue, fromPlain)
    const logos = async (bytes: Uint8Array, k: number) => {
      const slide = (await openPptx(bytes)).deck.slides[k]!
      const xml = strFromU8(unzipSync(bytes)[slide.path]!)
      return {
        red: (xml.match(/FF0000/g) ?? []).length,
        blue: (xml.match(/0000FF/g) ?? []).length,
        hidden: /<p:sld\b[^>]*showMasterSp="0"/.test(xml),
      }
    }
    const first = await savePptxOnto(doc, base)
    expect(await logos(first.bytes, 2)).toEqual({ red: 0, blue: 1, hidden: true })
    expect(await logos(first.bytes, 3)).toEqual({ red: 0, blue: 0, hidden: true })
    // on no layout of this deck: the layout of the slide before them
    const layoutOf = async (k: number) => (await openPptx(first.bytes)).deck.slides[k]!.layoutPath
    expect([await layoutOf(2), await layoutOf(3)]).toEqual([
      'ppt/slideLayouts/slideLayout2.xml',
      'ppt/slideLayouts/slideLayout2.xml',
    ])
    const back = (await importPptx(first.bytes)).doc
    const masterColors = (k: number) =>
      back.pages[k]!.elements.filter((e) => e.master).map((e) => e.type === 'shape' && e.fill)
    expect(masterColors(2)).toEqual([])
    expect(masterColors(3)).toEqual([])
    expect(back.pages[2]!.elements.some((e) => e.type === 'shape' && e.fill === '#0000ff')).toBe(
      true,
    )
    if (xmllintAvailable()) expect(await validatePptx(first.bytes)).toEqual([])
    // the next save keeps them as the slide's own
    fromBlue.elements.push(createShape({ shapeId: 'rect', fill: '#00ff00', x: 10, y: 10 }))
    const second = await savePptxOnto(doc, {
      bytes: first.bytes,
      source: first.source,
      snapshot: (() => {
        const before = structuredClone(doc)
        before.pages[2]!.elements.pop()
        return before
      })(),
    })
    expect(await logos(second.bytes, 2)).toEqual({ red: 0, blue: 1, hidden: true })
  })

  it('a duplicated slide with hidden background graphics keeps them hidden', async () => {
    const zip = fixture()
    edit(zip, 'ppt/slideMasters/slideMaster1.xml', (xml) =>
      xml.replace('</p:grpSpPr>', `</p:grpSpPr>${rect(99, 'Logo', 100000, 'FF0000')}`),
    )
    const { doc, base } = await load(zipSync(zip))
    const copy = structuredClone(doc.pages[1]!)
    copy.id = uid()
    for (const e of copy.elements) {
      e.id = uid()
      if (e.master) e.hidden = true
    }
    doc.pages.splice(2, 0, copy)
    const saved = await savePptxOnto(doc, base)
    const slide = (await openPptx(saved.bytes)).deck.slides[2]!
    const xml = strFromU8(unzipSync(saved.bytes)[slide.path]!)
    expect(xml).toMatch(/<p:sld\b[^>]*showMasterSp="0"/)
    expect(xml).not.toContain('FF0000')
  })

  it('a new slide is saved on its layout, not on the layout of the slide before it', async () => {
    const { doc, base } = await load(zipSync(fixture()))
    const titleSlide = 'ppt/slideLayouts/slideLayout1.xml'
    expect(doc.pages[1]!.layout).toBe('ppt/slideLayouts/slideLayout2.xml')
    const layout = doc.layouts!.find((l) => l.id === titleSlide)!
    expect(layout.name).toBe('Title Slide')
    // what New Slide with the Title Slide layout does, after a Title and Content slide
    const box = layout.placeholders.find((p) => p.role === 'title')!
    const title = createText({ text: 'Hello', x: box.x, y: box.y, width: box.width })
    const page = { ...structuredClone(doc.pages[1]!), id: uid(), layout: titleSlide }
    page.elements = [{ ...title, placeholder: 'title' as const }]
    doc.pages.splice(2, 0, page)
    const saved = await savePptxOnto(doc, base)
    const slide = (await openPptx(saved.bytes)).deck.slides[2]!
    expect(slide.layoutPath).toBe(titleSlide)
    const back = (await importPptx(saved.bytes)).doc.pages[2]!
    expect(back.layout).toBe(titleSlide)
    // the layout's empty placeholders are not left next to the page's own; its title is
    // the layout's title placeholder
    expect(
      back.elements
        .filter((e) => !e.master)
        .map((e) => e.type === 'text' && [e.placeholder, e.text]),
    ).toEqual([['title', 'Hello']])
    if (xmllintAvailable()) expect(await validatePptx(saved.bytes)).toEqual([])
  })

  it('a slide duplicated after a slide on another layout leaves that layout its own graphics', async () => {
    const zip = fixture()
    // only Title and Content draws a logo
    edit(zip, 'ppt/slideLayouts/slideLayout2.xml', (xml) =>
      xml.replace('</p:grpSpPr>', `</p:grpSpPr>${rect(99, 'Logo', 100000, 'FF0000')}`),
    )
    const { doc, base } = await load(zipSync(zip))
    expect(doc.pages[0]!.layout).toBe('ppt/slideLayouts/slideLayout1.xml')
    expect(doc.pages[1]!.elements.some((e) => e.master)).toBe(true)
    // the title slide, duplicated and moved after the Title and Content slide
    const copy = structuredClone(doc.pages[0]!)
    copy.id = uid()
    for (const e of copy.elements) e.id = uid()
    doc.pages.splice(2, 0, copy)
    const saved = await savePptxOnto(doc, base)
    const slide = (await openPptx(saved.bytes)).deck.slides[2]!
    expect(slide.layoutPath).toBe('ppt/slideLayouts/slideLayout1.xml')
    const xml = strFromU8(unzipSync(saved.bytes)[slide.path]!)
    expect(xml).not.toMatch(/showMasterSp="0"/)
    expect(xml).not.toContain('FF0000')
    expect((await importPptx(saved.bytes)).doc.pages[2]!.elements.some((e) => e.master)).toBe(false)
  })

  it('Change Layout inherits each level and preserves an explicit word on save and return', async () => {
    const zip = fixture()
    edit(zip, 'ppt/slides/slide2.xml', (xml) =>
      xml
        .replace('Financial results', 'Financial </a:t></a:r><a:r><a:rPr sz="3600"/><a:t>results')
        .replace(
          '<a:p><a:r><a:t>Product updates',
          '<a:p><a:pPr lvl="1"/><a:r><a:t>Product updates',
        ),
    )
    const { doc, base } = await load(zipSync(zip))
    expect((await savePptxOnto(doc, base)).bytes).toBe(base.bytes)
    const body = (page: Page) =>
      page.elements.find((e): e is TextElement => e.type === 'text' && e.placeholder === 'body')!
    const sizes = (page: Page) => {
      const el = body(page)
      return el.paragraphs!.flatMap((p) => p.runs.map((r) => (r.fontSize ?? el.fontSize) / 2))
    }
    const change = (layout: string) =>
      expect(
        applyDesignOpsInPlace(doc, [{ op: 'setSlideLayout', page: 1, layout }]),
      ).not.toHaveProperty('failure')
    const page = doc.pages[1]!
    change('Two Content')
    expect(sizes(page)).toEqual([28, 36, 24, 28])
    expect(body(page).autofit).toBe('shrink')
    expect(body(page).paragraphs![1]!.marker?.fontSize).toBeCloseTo(48)
    expect(body(page).paragraphs![0]!.spaceBefore).toBeCloseTo(13.44)
    const { bytes } = await savePptxOnto(doc, base)
    const xml = strFromU8(unzipSync(bytes)['ppt/slides/slide2.xml']!)
    const shape = xml.match(/<p:sp>[\s\S]*?<\/p:sp>/g)!.find((x) => x.includes('Financial'))!
    expect(shape).toContain('<a:normAutofit')
    const reopened = (await importPptx(bytes)).doc
    const glad = await readGlad(await writeGlad(doc))
    for (const deck of [reopened, glad]) {
      expect(sizes(deck.pages[1]!)).toEqual([28, 36, 24, 28])
      applyDesignOpsInPlace(deck, [{ op: 'setSlideLayout', page: 1, layout: 'Title and Content' }])
      expect(deck.pages[1]!.layout).toBe('ppt/slideLayouts/slideLayout2.xml')
    }
    expect(sizes(reopened.pages[1]!)).toEqual([28, 36, 24, 28])
    expect(sizes(glad.pages[1]!)).toEqual([32, 36, 28, 32])
    expect(body(glad.pages[1]!).paragraphs![1]!.marker?.fontSize).toBeCloseTo(56)
    change('Title and Content')
    expect(sizes(page)).toEqual([32, 36, 28, 32])
  })

  it('Change Layout keeps corner scaling and assistant fill through reopening', async () => {
    const { doc, base } = await load(zipSync(fixture()))
    const body = (page: Page) =>
      page.elements.find((e): e is TextElement => e.type === 'text' && e.placeholder === 'body')!
    const el = body(doc.pages[1]!)
    el.fontSize *= 1.5
    applyDesignOpsInPlace(doc, [
      { op: 'setFill', id: el.id, fill: '#123456' },
      { op: 'setSlideLayout', page: 1, layout: 'Two Content' },
    ])
    const look = { fontSize: 96, color: '#123456' }
    expect(el).toMatchObject(look)
    const second = doc.pages[1]!.elements.find(
      (e) => e.type === 'text' && e.placeholder === 'body2',
    )
    expect(second).toMatchObject({ fontSize: 56, autofit: 'shrink' })
    const { bytes } = await savePptxOnto(doc, base)
    expect(body((await importPptx(bytes)).doc.pages[1]!)).toMatchObject(look)
  })

  it("Change Layout writes the placeholders as the new layout's, an empty one included", async () => {
    const { doc, base } = await load(zipSync(fixture()))
    const page = doc.pages[1]!
    const titleSlide = doc.layouts!.find((l) => l.id === 'ppt/slideLayouts/slideLayout1.xml')!
    const before = page.elements.find((e) => e.type === 'text' && e.placeholder === 'title')
    expect(before?.type === 'text' && before.text).toBeTruthy()
    // what Change Layout does: a placeholder of a role the layout has moves to its box, the
    // ones missing come empty
    for (const ph of titleSlide.placeholders) {
      const el = page.elements.find((e) => e.type === 'text' && e.placeholder === ph.role)
      if (el) Object.assign(el, { x: ph.x, y: ph.y, width: ph.width, height: ph.height })
      else
        page.elements.push({
          ...createText({ text: '', x: ph.x, y: ph.y, width: ph.width, height: ph.height }),
          placeholder: ph.role,
        })
    }
    page.layout = titleSlide.id
    const saved = await savePptxOnto(doc, base)
    const slide = (await openPptx(saved.bytes)).deck.slides[1]!
    const xml = strFromU8(unzipSync(saved.bytes)[slide.path]!)
    // PowerPoint's placeholders of the new layout, where the page has them
    const sp = (type: string) =>
      [...xml.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)].map((m) => m[0]).find((x) => x.includes(type))
    const title = sp('<p:ph type="ctrTitle"/>')
    expect(title).toContain('<a:off ')
    // what the layout's text styles would add is written out
    expect(title).toContain('<a:buNone/>')
    expect(title).not.toContain('txBox="1"')
    const subtitle = sp('<p:ph type="subTitle" idx="1"/>')
    expect(subtitle).toBeDefined()
    expect(subtitle).not.toContain('<a:t>')
    const back = (await importPptx(saved.bytes)).doc.pages[1]!
    const reopened = back.elements.find((e) => e.type === 'text' && e.placeholder === 'title')
    expect(reopened?.type === 'text' && reopened.text).toBe(before?.type === 'text' && before.text)
    // the empty one is the subtitle again, to show its prompt
    expect(
      back.elements.flatMap((e) =>
        e.type === 'text' && e.placeholder === 'subtitle' ? [e.text] : [],
      ),
    ).toEqual([''])
    // and looks as it did: nothing of the new layout's text styles came in
    const look = (e: CanvasElement | undefined) =>
      e?.type === 'text' && [e.fontSize, e.fontFamily, e.color, e.align, e.listStyle, e.lineHeight]
    expect(look(reopened)).toEqual(look(before))
    expect(reopened && [reopened.x, reopened.y]).toEqual(
      [titleSlide.placeholders[0]!.x, titleSlide.placeholders[0]!.y].map((v) =>
        expect.closeTo(v, 0),
      ),
    )
    if (xmllintAvailable()) expect(await validatePptx(saved.bytes)).toEqual([])
  })

  it("an edited placeholder, an empty one typed into included, is saved as its layout's placeholder", async () => {
    const zip = fixture()
    // the title slide's subtitle, emptied
    edit(zip, 'ppt/slides/slide1.xml', (xml) =>
      xml.replace(
        /(<p:ph type="subTitle" idx="1"\/>[\s\S]*?<p:txBody>[\s\S]*?<a:lstStyle\/>)[\s\S]*?(<\/p:txBody>)/,
        '$1<a:p><a:endParaRPr lang="en-US"/></a:p>$2',
      ),
    )
    const { doc, base } = await load(zipSync(zip))
    const page = doc.pages[0]!
    const role = (r: string) =>
      page.elements.find((e) => e.type === 'text' && e.placeholder === r) as TextElement
    expect(role('subtitle').text).toBe('')
    for (const [r, text] of [
      ['title', 'New title'],
      ['subtitle', 'Typed'],
    ] as const)
      Object.assign(role(r), { text, paragraphs: undefined })
    const saved = await savePptxOnto(doc, base)
    const xml = strFromU8(unzipSync(saved.bytes)['ppt/slides/slide1.xml']!)
    expect(xml).toMatch(/<p:ph type="ctrTitle"\/>[\s\S]*?New title/)
    expect(xml).toMatch(/<p:ph type="subTitle" idx="1"\/>[\s\S]*?Typed/)
    const back = (await importPptx(saved.bytes)).doc.pages[0]!
    expect(
      back.elements.flatMap((e) =>
        e.type === 'text' && e.placeholder ? [[e.placeholder, e.text]] : [],
      ),
    ).toEqual([
      ['title', 'New title'],
      ['subtitle', 'Typed'],
    ])
  })

  // what the page does not hold is in the slide it was copied from
  it('a duplicated slide keeps its SmartArt, triggers, hover links, show actions and workbooks', async () => {
    const kept: Record<string, RegExp> = {
      '06-smartart': /<dgm:relIds/g,
      '09-transitions-animations': /nodeType="interactiveSeq"/g,
      '10-notes-sections-links': /<a:hlinkHover|jump=endshow/g,
      '05-charts': /<c:chart\b/g,
    }
    for (const [name, pattern] of Object.entries(kept)) {
      const original = new Uint8Array(readFileSync(resolve(repo, `fixtures/slides/${name}.pptx`)))
      const { doc, base } = await load(original)
      // every slide duplicated, and the title of each copy changed
      doc.pages = doc.pages.flatMap((page) => {
        const copy = clonePageWithNewIds(page)
        const title = copy.elements.find((e) => e.type === 'text' && e.placeholder === 'title')
        if (title) Object.assign(title, { text: 'Copy', paragraphs: undefined })
        return [page, copy]
      })
      const saved = await savePptxOnto(doc, base)
      expect(saved.notice, name).toEqual([])
      const { deck, archive } = await openPptx(saved.bytes)
      const xml = deck.slides.map((s) => archive.readText(s.path)!)
      const count = (x: string) => x.match(pattern)?.length ?? 0
      expect(
        xml.reduce((n, x) => n + count(x), 0),
        name,
      ).toBeGreaterThan(1)
      for (let i = 0; i < xml.length; i += 2) {
        expect(count(xml[i + 1]!), `${name}, slide ${i / 2 + 1}`).toBe(count(xml[i]!))
        expect(xml[i]).toBe(strFromU8(unzipSync(original)[deck.slides[i]!.path]!))
      }
      const back = (await importPptx(saved.bytes)).doc.pages
      expect(back.map((p) => p.notes)).toEqual(doc.pages.map((p) => p.notes))
      expect(back.map((p) => p.elements.length)).toEqual(doc.pages.map((p) => p.elements.length))
      if (xmllintAvailable()) expect(await validatePptx(saved.bytes), name).toEqual([])
      // saved again, nothing changed: the copies are slides of the file now
      const again = await savePptxOnto(structuredClone(doc), {
        bytes: saved.bytes,
        source: saved.source,
        snapshot: doc,
      })
      const second = await openPptx(again.bytes)
      expect(second.deck.slides.map((s) => second.archive.readText(s.path))).toEqual(xml)
    }
  })

  it('a duplicated slide keeps its comments apart from those of its original', async () => {
    const { doc, base } = await load(zipSync(fixture()))
    const note = (text: string) => ({
      id: uid(),
      author: 'Ann',
      text,
      x: 10,
      y: 10,
      at: '2026-12-24T10:00:00.000Z',
    })
    doc.pages[1]!.comments = [note('First')]
    const first = await savePptxOnto(doc, base)
    const next = structuredClone(doc)
    const copy = clonePageWithNewIds(next.pages[1]!)
    copy.comments = [note('Second')]
    next.pages.push(copy)
    const { bytes } = await savePptxOnto(next, {
      bytes: first.bytes,
      source: first.source,
      snapshot: doc,
    })
    const back = (await importPptx(bytes)).doc.pages
    expect(back[1]!.comments!.map((c) => c.text)).toEqual(['First'])
    expect(back.at(-1)!.comments!.map((c) => c.text)).toEqual(['Second'])
  })

  it('a duplicated slide keeps them when an element was added, one removed and others moved before the save', async () => {
    const kept: [string, number, RegExp][] = [
      ['05-charts', 0, /<c:chart\b/g],
      ['06-smartart', 0, /<dgm:relIds/g],
      ['09-transitions-animations', 4, /nodeType="interactiveSeq"/g],
      ['10-notes-sections-links', 5, /<a:hlinkHover/g],
    ]
    for (const [name, at, pattern] of kept) {
      const { doc, base } = await load(
        new Uint8Array(readFileSync(resolve(repo, `fixtures/slides/${name}.pptx`))),
      )
      const copy = clonePageWithNewIds(doc.pages[at]!)
      const title = copy.elements.find((e) => e.type === 'text' && e.placeholder === 'title')!
      copy.elements = copy.elements.filter((e) => e !== title)
      for (const e of copy.elements) if (!e.master && e.type !== 'text') e.x += 10
      copy.elements.unshift(createText({ text: 'Added', x: 40, y: 40, width: 300 }))
      doc.pages.splice(at + 1, 0, copy)
      const saved = await savePptxOnto(doc, base)
      // no shape with effects was written again: the timing stays, PowerPoint's Zoom with it
      expect(saved.notice, name).toEqual([])
      const { deck, archive } = await openPptx(saved.bytes)
      const xml = [at, at + 1].map((i) => archive.readText(deck.slides[i]!.path)!)
      const [was, now] = xml.map((x) => x.match(pattern)?.length ?? 0)
      expect(was, name).toBeGreaterThan(0)
      expect(now, name).toBe(was)
      expect(xml[1], name).toMatch(/Added/)
      expect(xml[1]!.match(/type="title"/g) ?? [], name).toEqual([])
      if (xmllintAvailable()) expect(await validatePptx(saved.bytes), name).toEqual([])
    }
  })

  it('a duplicated slide has a creation id of its own', async () => {
    const zip = fixture()
    const ext = (val: string) =>
      `<p:extLst><p:ext uri="{BB962C8B-B14F-4D97-AF65-F5344CB8AC3E}"><p14:creationId xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" val="${val}"/></p:ext></p:extLst></p:cSld>`
    edit(zip, 'ppt/slides/slide2.xml', (xml) => xml.replace('</p:cSld>', ext('585844817')))
    const { doc, base } = await load(zipSync(zip))
    doc.pages.splice(2, 0, clonePageWithNewIds(doc.pages[1]!))
    const { deck, archive } = await openPptx((await savePptxOnto(doc, base)).bytes)
    const [was, now] = [1, 2].map(
      (i) => /creationId [^>]*val="(\d+)"/.exec(archive.readText(deck.slides[i]!.path)!)?.[1],
    )
    expect(was).toBe('585844817')
    expect(now).toMatch(/^\d+$/)
    expect(now).not.toBe(was)
  })

  // PowerPoint 365 names the comments part in the slide too
  it('a duplicated slide keeps an independent PowerPoint 365 thread', async () => {
    const zip = fixture()
    const NS = 'http://schemas.microsoft.com/office/powerpoint/2018/8/main'
    zip['ppt/comments/modernComment_1.xml'] = strToU8(
      `<p188:cmLst xmlns:p188="${NS}"><p188:cm id="{C}" authorId="{A}"/></p188:cmLst>`,
    )
    edit(zip, '[Content_Types].xml', (xml) =>
      xml.replace(
        '</Types>',
        '<Override PartName="/ppt/comments/modernComment_1.xml" ContentType="application/vnd.ms-powerpoint.comments+xml"/></Types>',
      ),
    )
    edit(zip, 'ppt/slides/_rels/slide2.xml.rels', (xml) =>
      xml.replace(
        '</Relationships>',
        '<Relationship Id="rId70" Type="http://schemas.microsoft.com/office/2018/10/relationships/comments" Target="../comments/modernComment_1.xml"/></Relationships>',
      ),
    )
    edit(zip, 'ppt/slides/slide2.xml', (xml) =>
      xml.replace(
        '</p:sld>',
        `<p:extLst><p:ext uri="{6950BFC3-D8DA-4A85-94F7-54DA5524770B}"><p188:commentRel xmlns:p188="${NS}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rId70"/></p:ext></p:extLst></p:sld>`,
      ),
    )
    const { doc, base } = await load(zipSync(zip))
    doc.pages.splice(2, 0, clonePageWithNewIds(doc.pages[1]!))
    const { bytes } = await savePptxOnto(doc, base)
    const { deck, archive } = await openPptx(bytes)
    const [was, copy] = [1, 2].map((i) => archive.readText(deck.slides[i]!.path)!)
    expect(was).toContain('commentRel')
    expect(copy).toContain('commentRel')
    const rel = archive.readRels(deck.slides[2]!.path).get('rId70')!
    expect(rel.target).not.toBe('../comments/modernComment_1.xml')
    expect(archive.readText(resolveTarget(deck.slides[2]!.path, rel.target))).toMatch(
      /<p188:cm id="\{[A-F0-9-]{36}\}"/,
    )
    const ids = [...archive.readRels(deck.slides[2]!.path).values()].map((r) => r.id)
    for (const [, id] of copy!.matchAll(/\br:(?:id|embed|link)="([^"]+)"/g))
      expect(ids).toContain(id)
  })

  // a new slide that only looks like one of the original is not a copy of it
  it('a new slide with the elements of another by type and name, their content changed, is written afresh', async () => {
    const zip = unzipSync(
      new Uint8Array(readFileSync(resolve(repo, 'fixtures/slides/09-transitions-animations.pptx'))),
    )
    // effects that repeat stay in their slide only: a copy of it would have them
    edit(zip, 'ppt/slides/slide5.xml', (xml) =>
      xml.replaceAll(' presetClass=', ' repeatCount="2000" presetClass='),
    )
    const { doc, base } = await load(zipSync(zip))
    const copy = clonePageWithNewIds(doc.pages[4]!)
    for (const e of copy.elements) e.opacity = 0.5
    doc.pages.push(copy)
    const saved = await savePptxOnto(doc, base)
    const { deck, archive } = await openPptx(saved.bytes)
    expect(archive.readText(deck.slides.at(-1)!.path)).not.toContain('interactiveSeq')
  })

  describe('what a copy came from', () => {
    /** slide 1 of a fixture with three boxes more, and the pattern of what the model does not hold */
    const boxed = async (name: string, slide = 1) => {
      const zip = unzipSync(
        new Uint8Array(readFileSync(resolve(repo, `fixtures/slides/${name}.pptx`))),
      )
      const boxes = [90, 91, 92].map((id) => rect(id, `Box ${id}`, id * 10000, 'FF0000')).join('')
      edit(zip, `ppt/slides/slide${slide}.xml`, (xml) =>
        xml.replace('</p:spTree>', `${boxes}</p:spTree>`),
      )
      const loaded = await load(zipSync(zip))
      return { ...loaded, page: loaded.doc.pages[slide - 1]! }
    }
    /** a copy that keeps only the element `kept` as it was */
    const rewritten = (page: Page, kept: (e: CanvasElement) => boolean) => {
      const copy = clonePageWithNewIds(page)
      const own = copy.elements.find((e) => !e.master && kept(e))!
      expect(own).toBeDefined()
      const text = createText({ text: 'Written later', x: 40, y: 40, width: 300 })
      copy.elements = [...copy.elements.filter((e) => e.master), own, text]
      return copy
    }
    const slidesOf = async (bytes: Uint8Array) => {
      if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
      const { deck, archive } = await openPptx(bytes)
      return deck.slides.map((s) => ({ ...s, xml: archive.readText(s.path)!, archive }))
    }

    it('a duplicated slide changed almost wholly keeps its SmartArt, workbook and hover link', async () => {
      const cases = [
        ['06-smartart', 1, (e: CanvasElement) => e.type === 'group', /<dgm:relIds/],
        ['05-charts', 1, (e: CanvasElement) => e.type === 'chart', /<c:chart\b/],
        ['10-notes-sections-links', 6, (e: CanvasElement) => e.name === 'Oval 3', /hlinkHover/],
      ] as const
      for (const [name, at, kept, pattern] of cases) {
        const { doc, base, page } = await boxed(name, at)
        doc.pages.splice(at, 0, rewritten(page, kept))
        const saved = await savePptxOnto(doc, base, { copied: copiedIds })
        const copy = (await slidesOf(saved.bytes))[at]!
        expect(copy.xml, name).toMatch(pattern)
        expect(copy.xml, name).toContain('Written later')
        expect(copy.xml, name).not.toContain('"Box 9')
        expect(saved.notice, name).toEqual([])
        if (name !== '05-charts') continue
        const chart = [...copy.archive.readRels(copy.path).values()].find((r) =>
          r.type.endsWith('/chart'),
        )!
        const own = copy.archive.readRels(`ppt/charts/${chart.target.split('/').pop()}`)
        expect([...own.values()].some((r) => r.type.endsWith('/package'))).toBe(true)
      }
    })

    it('a copy of a copy keeps its SmartArt when both slides it came from are deleted', async () => {
      const { doc, base, page } = await boxed('06-smartart')
      const diagram = (e: CanvasElement) => e.type === 'group'
      const copy = rewritten(rewritten(page, diagram), diagram)
      doc.pages[0] = copy
      const saved = await savePptxOnto(doc, base, { copied: copiedIds })
      const slides = await slidesOf(saved.bytes)
      expect(slides).toHaveLength(base.snapshot.pages.length)
      expect(slides[0]!.xml).toMatch(/<dgm:relIds/)
      expect(saved.notice).toEqual([])
    })

    it('a copy of a copy made before a reload keeps its SmartArt', async () => {
      const { doc, base, page } = await boxed('06-smartart')
      const first = clonePageWithNewIds(page)
      // the reload forgets what the first was copied from
      copiedIds.clear()
      const second = clonePageWithNewIds(first)
      doc.pages.push(first, second)
      const saved = await savePptxOnto(doc, base, { copied: copiedIds })
      const slides = await slidesOf(saved.bytes)
      for (const slide of slides.slice(-2)) expect(slide.xml).toMatch(/<dgm:relIds/)
      expect(saved.notice).toEqual([])
    })

    it('a copy of a copy made before a reload, whose own slide is deleted, has its SmartArt written from its outline', async () => {
      const { doc, base, page } = await boxed('06-smartart')
      const first = clonePageWithNewIds(page)
      copiedIds.clear()
      doc.pages.push(clonePageWithNewIds(first))
      const saved = await savePptxOnto(doc, base, { copied: copiedIds })
      expect((await slidesOf(saved.bytes)).at(-1)!.xml).toMatch(/<dgm:relIds/)
      expect(saved.notice).toEqual([])
    })

    it('a slide pasted from another deck is not taken for a slide of this one', async () => {
      const { doc, base } = await boxed('10-notes-sections-links', 6)
      const other = await boxed('10-notes-sections-links', 6)
      doc.pages.push(clonePageWithNewIds(other.page))
      const saved = await savePptxOnto(doc, base, { copied: copiedIds })
      expect((await slidesOf(saved.bytes)).at(-1)!.xml).not.toMatch(/hlinkHover/)
    })

    it('a slide cut, saved and pasted with its own id is not taken for one like it', async () => {
      const last = async (pasted: boolean) => {
        const { doc, base } = await boxed('10-notes-sections-links', 6)
        // one that the file no longer has
        const { page } = await boxed('10-notes-sections-links', 6)
        copiedIds.clear()
        doc.pages.push(pasted ? clonePageMappingIds(page, new Map(), (of) => of.id) : page)
        expect(doc.pages.at(-1)!.id).toBe(page.id)
        const saved = await savePptxOnto(doc, base, { copied: copiedIds })
        return (await slidesOf(saved.bytes)).at(-1)!.xml
      }
      expect(await last(true)).not.toMatch(/hlinkHover/)
      // without a record it is, as a copy made before a reload
      expect(await last(false)).toMatch(/hlinkHover/)
    })
  })

  // PowerPoint's own layouts leave the frame of a title or body like the master's out
  it("a moved title stays a title, and New Slide has its boxes, on a layout whose placeholders have the master's frame", async () => {
    const { doc, base } = await load(
      new Uint8Array(readFileSync(resolve(repo, 'fixtures/slides/10-notes-sections-links.pptx'))),
    )
    const page = doc.pages[2]!
    const title = page.elements.find((e) => e.type === 'text' && e.placeholder === 'title')!
    title.x += 40
    // the boxes New Slide puts on a slide of this layout
    const layout = doc.layouts!.find((l) => l.name === 'Title and Content')!
    expect(layout.placeholders.map((p) => p.role)).toEqual(['title', 'body'])
    const [box] = layout.placeholders
    const text = createText({ text: 'Added', x: box!.x, y: box!.y, width: box!.width })
    const added = { ...createPage(), layout: layout.id }
    added.elements = [{ ...text, placeholder: 'title' as const }]
    doc.pages.push(added)
    const saved = await savePptxOnto(doc, base)
    const { deck } = await openPptx(saved.bytes)
    const xml = (i: number) => strFromU8(unzipSync(saved.bytes)[deck.slides[i]!.path]!)
    expect(xml(2)).toMatch(/<p:ph type="title"\/>/)
    expect(xml(doc.pages.length - 1)).toMatch(/<p:ph type="title"\/>[\s\S]*Added/)
    const back = (await importPptx(saved.bytes)).doc
    const again = back.pages[2]!.elements.find(
      (e) => e.type === 'text' && e.placeholder === 'title',
    )
    expect(again).toMatchObject({ x: title.x, text: (title as TextElement).text })
    if (xmllintAvailable()) expect(await validatePptx(saved.bytes)).toEqual([])
  })

  it('a slide whose layout changed is saved on the new layout, its placeholders where the page has them', async () => {
    const zip = fixture()
    // only Title and Content draws a logo
    edit(zip, 'ppt/slideLayouts/slideLayout2.xml', (xml) =>
      xml.replace('</p:grpSpPr>', `</p:grpSpPr>${rect(99, 'Logo', 100000, 'FF0000')}`),
    )
    const { doc, base } = await load(zipSync(zip))
    const page = doc.pages[1]!
    expect(page.layout).toBe('ppt/slideLayouts/slideLayout2.xml')
    const text = (els: CanvasElement[]) =>
      els
        .filter((e) => !e.master && e.type === 'text')
        .map((e) => e.type === 'text' && [e.placeholder, e.text, Math.round(e.x), Math.round(e.y)])
    const before = text(page.elements)
    expect(before.length).toBeGreaterThan(1)
    // Change Layout to Title Slide (which would also move the title to its box)
    page.layout = 'ppt/slideLayouts/slideLayout1.xml'
    // and a slide pasted after it from a deck with no such layout: on no layout, with the
    // master graphics of the slide it lands after (the old layout's logo)
    const pasted = structuredClone(page)
    pasted.id = uid()
    delete pasted.layout
    pasted.elements = pasted.elements.filter((e) => e.master).map((e) => ({ ...e, id: uid() }))
    doc.pages.splice(2, 0, pasted)
    const saved = await savePptxOnto(doc, base)
    const slides = (await openPptx(saved.bytes)).deck.slides
    const slide = slides[1]!
    expect(slide.layoutPath).toBe('ppt/slideLayouts/slideLayout1.xml')
    // it goes on the layout the slide before it is saved on, where the logo is its own
    expect(slides[2]!.layoutPath).toBe('ppt/slideLayouts/slideLayout1.xml')
    expect(strFromU8(unzipSync(saved.bytes)[slides[2]!.path]!)).toMatch(
      /<p:sld\b[^>]*showMasterSp="0"[\s\S]*FF0000/,
    )
    const back = (await importPptx(saved.bytes)).doc.pages[1]!
    expect(back.layout).toBe('ppt/slideLayouts/slideLayout1.xml')
    // the old layout's logo, which the page still has, stays on the slide
    expect(strFromU8(unzipSync(saved.bytes)[slide.path]!)).toContain('FF0000')
    // the text stays where it was, whatever the new layout's placeholders say
    expect(text(back.elements).map((t) => t && t.slice(1))).toEqual(
      before.map((t) => t && t.slice(1)),
    )
    if (xmllintAvailable()) expect(await validatePptx(saved.bytes)).toEqual([])
  })

  it('a slide whose layout changed keeps its table placeholder, and its picture placeholder where it was', async () => {
    const zip = fixture()
    const table =
      '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="20" name="Table"/><p:cNvGraphicFramePr>' +
      '<a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr><p:ph idx="13"/></p:nvPr>' +
      '</p:nvGraphicFramePr><p:xfrm><a:off x="1000000" y="4000000"/><a:ext cx="4000000" cy="370840"/>' +
      '</p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">' +
      '<a:tbl><a:tblPr/><a:tblGrid><a:gridCol w="4000000"/></a:tblGrid><a:tr h="370840"><a:tc>' +
      '<a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>Cell</a:t></a:r></a:p>' +
      '</a:txBody><a:tcPr/></a:tc></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>'
    // the picture in a placeholder, its frame the placeholder's
    edit(zip, 'ppt/slides/slide3.xml', (xml) =>
      xml
        .replace('<p:nvPr/></p:nvPicPr>', '<p:nvPr><p:ph idx="1"/></p:nvPr></p:nvPicPr>')
        .replace(/(<p:pic>[\s\S]*?)<a:xfrm>[\s\S]*?<\/a:xfrm>/, '$1')
        .replace('</p:spTree>', `${table}</p:spTree>`),
    )
    const { doc, base } = await load(zipSync(zip))
    const page = doc.pages[2]!
    expect(page.layout).toBe('ppt/slideLayouts/slideLayout6.xml')
    const frames = (els: CanvasElement[]) =>
      els
        .filter((e) => e.type === 'image' || e.type === 'table')
        .map((e) => [e.type, Math.round(e.x), Math.round(e.y), Math.round(e.width)])
    const before = frames(page.elements)
    expect(before.map((f) => f[0]).sort()).toEqual(['image', 'table'])
    page.layout = 'ppt/slideLayouts/slideLayout1.xml'
    const saved = await savePptxOnto(doc, base)
    const slide = (await openPptx(saved.bytes)).deck.slides[2]!
    expect(slide.layoutPath).toBe('ppt/slideLayouts/slideLayout1.xml')
    // the table is the file's, not written again (as a picture)
    expect(strFromU8(unzipSync(saved.bytes)[slide.path]!)).toContain(
      '<p:cNvPr id="20" name="Table"/>',
    )
    expect(frames((await importPptx(saved.bytes)).doc.pages[2]!.elements)).toEqual(before)
    if (xmllintAvailable()) expect(await validatePptx(saved.bytes)).toEqual([])
  })

  it('New Slide leaves the master and layout graphics to them, on a layout in use or not', async () => {
    const zip = fixture()
    edit(zip, 'ppt/slideMasters/slideMaster1.xml', (xml) =>
      xml.replace('</p:grpSpPr>', `</p:grpSpPr>${rect(99, 'Logo', 100000, 'FF0000')}`),
    )
    // Section Header (no slide on it) draws a bar of its own; Blank (none either) hides
    // the master's logo
    edit(zip, 'ppt/slideLayouts/slideLayout3.xml', (xml) =>
      xml.replace('</p:grpSpPr>', `</p:grpSpPr>${rect(98, 'Bar', 2000000, '00FF00')}`),
    )
    edit(zip, 'ppt/slideLayouts/slideLayout7.xml', (xml) =>
      xml.replace(/<p:sldLayout\b/, '<p:sldLayout showMasterSp="0"'),
    )
    const { doc, base } = await load(zipSync(zip))
    const at = (k: number) => `ppt/slideLayouts/slideLayout${k}.xml`
    // what New Slide does
    const added = [1, 3, 7].map((k) => {
      const layout = doc.layouts!.find((l) => l.id === at(k))!
      return {
        id: uid(),
        background: doc.pages[0]!.background,
        layout: layout.id,
        elements: masterGraphicsFor(doc, layout.id)!,
      }
    })
    expect(added.map((p) => p.elements.map((e) => e.type === 'shape' && e.fill))).toEqual([
      ['#ff0000'],
      ['#ff0000', '#00ff00'],
      [],
    ])
    doc.pages.push(...added)
    const saved = await savePptxOnto(doc, base)
    const slides = (await openPptx(saved.bytes)).deck.slides
    for (const [i, page] of added.entries()) {
      const slide = slides[base.snapshot.pages.length + i]!
      expect(slide.layoutPath).toBe(page.layout)
      const xml = strFromU8(unzipSync(saved.bytes)[slide.path]!)
      expect(xml).not.toMatch(/showMasterSp="0"|FF0000|00FF00/)
      for (const el of page.elements)
        expect(saved.source.pages[page.id]!.elements[el.id]).toBe('decoration')
    }
  })

  it('a new slide on its layout’s background leaves it to the layout', async () => {
    const { doc, base } = await load(zipSync(fixture()))
    const page = (background: Page['background']) => ({
      id: uid(),
      background,
      layout: doc.layouts![0]!.id,
      elements: masterGraphicsFor(doc, doc.layouts![0]!.id)!,
    })
    const inherited = doc.masters!.find((m) => m.layout === doc.layouts![0]!.id)!.page.background
    doc.pages.push(page(inherited), page('#123456'))
    const { bytes } = await savePptxOnto(doc, base)
    const slides = (await openPptx(bytes)).deck.slides.slice(-2)
    expect(slides.map((s) => /<p:bg\b/.test(s.bodyPrefix))).toEqual([false, true])
  })

  it('a duplicated slide whose layout has no original slide left leaves master graphics to the master', async () => {
    const zip = fixture()
    edit(zip, 'ppt/slideMasters/slideMaster1.xml', (xml) =>
      xml.replace('</p:grpSpPr>', `</p:grpSpPr>${rect(99, 'Logo', 100000, 'FF0000')}`),
    )
    const { doc, base } = await load(zipSync(zip))
    // footer, date and slide number on (Insert › Header & Footer)
    edit(zip, 'ppt/slideMasters/slideMaster1.xml', (xml) =>
      xml.replace('<p:txStyles>', '<p:hf hdr="0" ftr="1" sldNum="1" dt="1"/><p:txStyles>'),
    )
    // slide 2 is the only slide on slideLayout2: duplicate it, then delete the original
    const copy = structuredClone(doc.pages[1]!)
    copy.id = uid()
    const reId = (els: CanvasElement[]) =>
      els.forEach((e) => {
        e.id = uid()
        if (e.type === 'group') reId(e.children)
      })
    reId(copy.elements)
    doc.pages.splice(1, 1, copy)
    const saved = await savePptxOnto(doc, base)
    const slide = (await openPptx(saved.bytes)).deck.slides[1]!
    expect(slide.layoutPath).toBe('ppt/slideLayouts/slideLayout2.xml')
    const xml = strFromU8(unzipSync(saved.bytes)[slide.path]!)
    expect(xml).not.toMatch(/showMasterSp="0"|FF0000/)
    // reopened, the master draws the logo once
    const reopened = (await importPptx(saved.bytes)).doc.pages[1]!
    const logos = reopened.elements.filter((e) => e.type === 'shape' && e.fill === '#ff0000')
    expect(logos.map((e) => !!e.master)).toEqual([true])
  })

  it('a new slide with hidden background graphics shows no footer, date or slide number', async () => {
    const zip = fixture()
    edit(zip, 'ppt/slideMasters/slideMaster1.xml', (xml) =>
      xml.replace('<p:txStyles>', '<p:hf hdr="0" ftr="1" sldNum="1" dt="1"/><p:txStyles>'),
    )
    const { doc, base } = await load(zipSync(zip))
    const fields = (p: { elements: CanvasElement[] }) =>
      p.elements.filter((e) => e.master && !e.hidden && e.type === 'text')
    expect(fields(doc.pages[1]!).length).toBeGreaterThan(0)
    const copy = structuredClone(doc.pages[1]!)
    copy.id = uid()
    for (const e of copy.elements) {
      e.id = uid()
      if (e.master) e.hidden = true
    }
    doc.pages.splice(2, 0, copy)
    const saved = await savePptxOnto(doc, base)
    const xml = strFromU8(
      unzipSync(saved.bytes)[(await openPptx(saved.bytes)).deck.slides[2]!.path]!,
    )
    expect(xml).toMatch(/<p:sld\b[^>]*showMasterSp="0"/)
    expect(fields((await importPptx(saved.bytes)).doc.pages[2]!)).toEqual([])
  })

  it('an added table gets a shape id no shape on the slide has, group children included', async () => {
    const zip = fixture()
    const slide = 'ppt/slides/slide1.xml'
    const top = Math.max(
      ...[...strFromU8(zip[slide]!).matchAll(/<p:cNvPr id="(\d+)"/g)].map((m) => Number(m[1])),
    )
    // a group whose children carry the highest ids, as a paste numbers them
    const group =
      `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${top + 1}" name="Group"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
      '<p:grpSpPr><a:xfrm><a:off x="1000000" y="3000000"/><a:ext cx="1500000" cy="500000"/>' +
      '<a:chOff x="1000000" y="3000000"/><a:chExt cx="1500000" cy="500000"/></a:xfrm></p:grpSpPr>' +
      rect(top + 2, 'Child 1', 1000000, '00AA00') +
      rect(top + 3, 'Child 2', 2000000, '00AA00') +
      '</p:grpSp>'
    edit(zip, slide, (xml) => xml.replace('</p:spTree>', `${group}</p:spTree>`))
    const { doc, base } = await load(zipSync(zip))
    doc.pages[0]!.elements.push(
      createTable({ rows: 2, cols: 2, x: 100, y: 600, width: 400, height: 100 }),
    )
    const saved = await savePptxOnto(doc, base)
    const ids = [...strFromU8(unzipSync(saved.bytes)[slide]!).matchAll(/<p:cNvPr id="(\d+)"/g)].map(
      (m) => Number(m[1]),
    )
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([])
  })

  it('a deck with no slides saves with the slides added to it', async () => {
    const zip = fixture()
    edit(zip, 'ppt/presentation.xml', (xml) =>
      xml.replace(/<p:sldIdLst>[\s\S]*?<\/p:sldIdLst>/, ''),
    )
    const { doc, base } = await load(zipSync(zip))
    expect(doc.pages).toHaveLength(1)
    doc.pages[0]!.elements.push(createShape({ shapeId: 'rect', fill: '#00ff00', x: 10, y: 10 }))
    const saved = await savePptxOnto(doc, base)
    const back = await importPptx(saved.bytes)
    expect(back.doc.pages).toHaveLength(1)
    expect(back.doc.pages[0]!.elements).toHaveLength(1)
    // the result is a base for the next save
    expect(Object.keys(saved.source.pages)).toEqual([doc.pages[0]!.id])
    const again = await savePptxOnto(doc, {
      bytes: saved.bytes,
      source: saved.source,
      snapshot: structuredClone(doc),
    })
    expect((await importPptx(again.bytes)).doc.pages[0]!.elements).toHaveLength(1)
    if (xmllintAvailable()) expect(await validatePptx(saved.bytes)).toEqual([])
  })

  it('an unedited deck with no slides saves unchanged', async () => {
    const zip = fixture()
    for (const name of Object.keys(zip)) if (name.startsWith('ppt/slides/')) delete zip[name]
    edit(zip, 'ppt/presentation.xml', (xml) =>
      xml.replace(/<p:sldIdLst>[\s\S]*?<\/p:sldIdLst>/, ''),
    )
    edit(zip, '[Content_Types].xml', (xml) =>
      xml.replace(/<Override PartName="\/ppt\/slides\/[^>]*>/g, ''),
    )
    edit(zip, 'ppt/_rels/presentation.xml.rels', (xml) =>
      xml.replace(/<Relationship [^>]*relationships\/slide"[^>]*>/g, ''),
    )
    const original = zipSync(zip)
    const { doc, base } = await load(original)
    // the blank page the editor shows for it is not a slide of the file
    expect(doc.pages).toHaveLength(1)
    const saved = await savePptxOnto(doc, base)
    expect(saved.bytes).toEqual(original)
    expect(saved.source).toEqual(base.source)
  })

  it('a macro-enabled deck with no slides keeps its VBA project when slides are added', async () => {
    const zip = fixture()
    const VBA = 'http://schemas.microsoft.com/office/2006/relationships/vbaProject'
    const vbaType =
      '<Override PartName="/ppt/vbaProject.bin" ContentType="application/vnd.ms-office.vbaProject"/>'
    const vbaRel = `<Relationship Id="rId99" Type="${VBA}" Target="vbaProject.bin"/>`
    const project = new Uint8Array([0xcc, 0x61, 0xff, 0x00, 0x01, 0x02, 0x03])
    // as PowerPoint saves a template with no slides: no slide parts and no slide list
    for (const name of Object.keys(zip)) if (name.startsWith('ppt/slides/')) delete zip[name]
    edit(zip, 'ppt/presentation.xml', (xml) =>
      xml.replace(/<p:sldIdLst>[\s\S]*?<\/p:sldIdLst>/, ''),
    )
    edit(zip, '[Content_Types].xml', (xml) =>
      xml
        .replace(/<Override PartName="\/ppt\/slides\/[^>]*>/g, '')
        .replace('</Types>', `${vbaType}</Types>`)
        .replace(
          'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml',
          'application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml',
        ),
    )
    edit(zip, 'ppt/_rels/presentation.xml.rels', (xml) =>
      xml
        .replace(/<Relationship [^>]*relationships\/slide"[^>]*>/g, '')
        .replace('</Relationships>', `${vbaRel}</Relationships>`),
    )
    zip['ppt/vbaProject.bin'] = project
    const { doc, base } = await load(zipSync(zip))
    doc.pages.push(createPage())
    const saved = unzipSync((await savePptxOnto(doc, base)).bytes)
    expect(saved['ppt/vbaProject.bin']).toEqual(project)
    expect(strFromU8(saved['[Content_Types].xml']!)).toContain(vbaType)
    expect(strFromU8(saved['[Content_Types].xml']!)).toContain('presentation.macroEnabled.main+xml')
    expect(strFromU8(saved['ppt/_rels/presentation.xml.rels']!)).toContain(vbaRel)
    expect((await importPptx(zipSync(saved))).doc.pages).toHaveLength(2)
  })
})

describe('a deck that lists a slide whose part is missing', () => {
  const damaged = () => {
    const zip = fixture()
    delete zip['ppt/slides/slide3.xml']
    return zipSync(zip)
  }
  const shown = (pages: readonly Page[]) =>
    pages.map((page) => page.elements.flatMap((el) => (el.type === 'text' ? [el.text] : [])))

  it('deleting a slide takes that slide out of the file, and no other', async () => {
    const { doc, base } = await load(damaged())
    doc.pages.splice(1, 1)
    const { bytes } = await savePptxOnto(doc, base)
    expect(shown((await importPptx(bytes)).doc.pages)).toEqual(shown(doc.pages))
  })

  it('a moved slide is at its new place, and the listed one keeps its own', async () => {
    const { doc, base } = await load(damaged())
    doc.pages.push(doc.pages.shift()!)
    const { bytes } = await savePptxOnto(doc, base)
    expect(shown((await importPptx(bytes)).doc.pages)).toEqual(shown(doc.pages))
    const list = (zip: Record<string, Uint8Array>) =>
      [...strFromU8(zip['ppt/presentation.xml']!).matchAll(/<p:sldId [^>]*r:id="([^"]*)"/g)].map(
        (m) => m[1],
      )
    expect(list(unzipSync(bytes))[2]).toBe(list(unzipSync(base.bytes))[2])
  })

  it('a copy in the place of a deleted slide is there, also where the list declares a namespace', async () => {
    const zip = fixture()
    edit(zip, 'ppt/presentation.xml', (xml) =>
      xml.replace(
        '<p:sldIdLst>',
        '<p:sldIdLst xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
      ),
    )
    const { doc, base } = await load(zipSync(zip))
    doc.pages.splice(3, 1, clonePageWithNewIds(doc.pages[4]!))
    const { bytes } = await savePptxOnto(doc, base)
    expect(shown((await importPptx(bytes)).doc.pages)).toEqual(shown(doc.pages))
  })
})
