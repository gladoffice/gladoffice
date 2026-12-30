// SPDX-License-Identifier: Apache-2.0
// Superscript and subscript (docs/spec/editors.md, Rich text).
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import {
  createDocument,
  createShape,
  createText,
  parseGladOfficeFile,
  serializeDoc,
  withPageNumber,
  paragraphMarkers,
  type TextElement,
} from '@gladoffice/artboard/model'
import { openPptx, type TextElement as PptxText } from '@gladoffice/pptx-engine'
import { exportPptx, importPptx, savePptxOnto } from '../src/index'

const repo = resolve(import.meta.dirname, '../../..')

describe('superscript and subscript', () => {
  it('runs keep their raised and lowered text through PowerPoint', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Script' })
    const text = createText({ text: 'E = mc2 and H2O', x: 100, y: 100, width: 800, height: 100 })
    text.paragraphs = [
      {
        runs: [
          { text: 'E = mc' },
          { text: '2', baseline: 'super' },
          { text: ' and H' },
          { text: '2', baseline: 'sub' },
          { text: 'O' },
        ],
      },
    ]
    doc.pages[0]!.elements.push(text)
    const { bytes } = await exportPptx(doc)
    const { doc: back, report } = await importPptx(bytes)
    expect(report.items.some((i) => i.code === 'text.baseline')).toBe(false)
    const runs = (back.pages[0]!.elements[0] as TextElement).paragraphs![0]!.runs
    expect(runs.map((r) => [r.text, r.baseline])).toEqual([
      ['E = mc', undefined],
      ['2', 'super'],
      [' and H', undefined],
      ['2', 'sub'],
      ['O', undefined],
    ])
  })
})

describe('slide number field', () => {
  it("a slide number box is PowerPoint's slidenum field, numbered per slide", async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Numbers' })
    doc.pages.push({ ...doc.pages[0]!, id: 'p2', elements: [] })
    for (const page of doc.pages) {
      const box = createText({ text: '#', x: 1700, y: 1000, width: 120, height: 50 })
      box.field = 'slide-number'
      page.elements.push(box)
    }
    const { bytes } = await exportPptx(doc)
    const opened = await openPptx(bytes)
    const fields = opened.deck.slides.map((s) =>
      (s.elements[0] as PptxText).text!.paragraphs[0]!.runs.filter((r) => r.field),
    )
    expect(fields.map((f) => f.map((r) => [r.field, r.text]))).toEqual([
      [['slidenum', '1']],
      [['slidenum', '2']],
    ])
    const { doc: back, report } = await importPptx(bytes)
    expect(report.items.some((i) => i.code === 'text.field')).toBe(false)
    expect(back.pages.map((p) => (p.elements[0] as TextElement).field)).toEqual([
      'slide-number',
      'slide-number',
    ])
    expect(withPageNumber(back.pages[1]!.elements[0] as TextElement, 2).text).toBe('2')
  })
})

describe('links on text runs', () => {
  it('an area to click without fill, line or text opens with its link', async () => {
    const original = createDocument({ width: 1920, height: 1080, name: 'Links' })
    const area = createShape({ fill: 'transparent', strokeWidth: 0, x: 40, y: 60 })
    area.link = { url: 'https://example.com/map' }
    original.pages[0]!.elements.push(area, createShape({ fill: 'transparent', strokeWidth: 0 }))
    const { doc } = await importPptx((await exportPptx(original)).bytes)
    // the one without a link shows and does nothing: it is left out as before
    expect(doc.pages[0]!.elements).toMatchObject([
      { type: 'shape', fill: 'transparent', x: 40, y: 60, link: area.link },
    ])
  })

  it('cutting and pasting a box keeps the separate link on all its text', async () => {
    const original = createDocument({ width: 1920, height: 1080, name: 'Links' })
    const help = 'https://example.com/help'
    const home = 'https://example.com/home'
    const box = createText({ text: 'Help', width: 600, height: 80 })
    box.link = { url: home }
    box.paragraphs = [{ runs: [{ text: 'Help', href: help }] }]
    original.pages[0]!.elements.push(box)
    const { bytes } = await exportPptx(original)
    const { doc, source } = await importPptx(bytes)
    const snapshot = structuredClone(doc)
    const elements = doc.pages[0]!.elements
    elements.push({ ...elements.pop()!, id: 'pasted' })
    const saved = await savePptxOnto(doc, { bytes, source, snapshot })
    const back = (await importPptx(saved.bytes)).doc.pages[0]!.elements[0] as TextElement
    expect(back.link).toEqual({ url: home })
    expect(back.paragraphs?.[0]?.runs[0]?.href).toBe(help)
  })

  it('a pasted text box keeps its own link and the separate link on here', async () => {
    const original = createDocument({ width: 1920, height: 1080, name: 'Links' })
    const help = 'https://example.com/help'
    const home = 'https://example.com/home'
    const box = createText({ text: 'Click here', x: 100, y: 100, width: 600, height: 80 })
    box.paragraphs = [{ runs: [{ text: 'Click ' }, { text: 'here', href: help }] }]
    original.pages[0]!.elements.push(box)
    const { bytes } = await exportPptx(original)
    const { doc, source } = await importPptx(bytes)
    const snapshot = structuredClone(doc)
    const page = doc.pages[0]!
    const cut = page.elements.pop()!
    page.elements.push({ ...cut, id: 'pasted', link: { url: home } })
    const saved = await savePptxOnto(doc, { bytes, source, snapshot })
    const back = (await importPptx(saved.bytes)).doc.pages[0]!.elements[0] as TextElement
    expect(back.link).toEqual({ url: home })
    expect(back.paragraphs![0]!.runs).toContainEqual(
      expect.objectContaining({ text: 'here', href: help }),
    )
  })

  it('a run links to a web page or a slide, through PowerPoint and back', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Links' })
    doc.pages.push({ ...doc.pages[0]!, id: 'second', elements: [] })
    const text = createText({
      text: 'Read the docs or go on',
      x: 100,
      y: 100,
      width: 900,
      height: 80,
    })
    text.paragraphs = [
      {
        runs: [
          { text: 'Read ' },
          { text: 'the docs', href: 'https://example.com/docs', underline: true },
          { text: ' or ' },
          { text: 'go on', href: 'page:second' },
        ],
      },
    ]
    doc.pages[0]!.elements.push(text)
    const { bytes } = await exportPptx(doc)
    const opened = await openPptx(bytes)
    expect(opened.deck.slides[0]!.originalXml.match(/<a:hlinkClick/g)).toHaveLength(2)
    const { doc: back, report } = await importPptx(bytes)
    expect(report.items.some((i) => i.code === 'text.run-link')).toBe(false)
    const runs = (back.pages[0]!.elements[0] as TextElement).paragraphs![0]!.runs
    expect(runs.map((r) => [r.text, r.href])).toEqual([
      ['Read ', undefined],
      ['the docs', 'https://example.com/docs'],
      [' or ', undefined],
      ['go on', `page:${back.pages[1]!.id}`],
    ])
  })

  it('slide-step links round-trip through PowerPoint as show jumps', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Steps' })
    const text = createText({ text: 'Next or first', x: 100, y: 100, width: 900, height: 80 })
    text.paragraphs = [
      {
        runs: [
          { text: 'Next', href: 'show:next' },
          { text: ' or ' },
          { text: 'first', href: 'show:first' },
        ],
      },
    ]
    const box = createText({ text: 'Back', x: 100, y: 300, width: 300, height: 80 })
    box.link = { show: 'previous' }
    const end = createText({ text: 'End', x: 100, y: 500, width: 300, height: 80 })
    end.link = { show: 'last' }
    doc.pages[0]!.elements.push(text, box, end)
    const { bytes } = await exportPptx(doc)
    const xml = (await openPptx(bytes)).deck.slides[0]!.originalXml
    for (const jump of ['nextslide', 'firstslide', 'previousslide', 'lastslide'])
      expect(xml).toContain(`ppaction://hlinkshowjump?jump=${jump}`)
    const { doc: back, report } = await importPptx(bytes)
    expect(report.items.some((i) => i.code === 'link.action')).toBe(false)
    const [t, b, e] = back.pages[0]!.elements as TextElement[]
    expect(t!.paragraphs![0]!.runs.map((r) => r.href)).toEqual([
      'show:next',
      undefined,
      'show:first',
    ])
    expect(b!.link).toEqual({ show: 'previous' })
    expect(e!.link).toEqual({ show: 'last' })
  })

  it('End Show and Last Slide Viewed links come in and are saved back', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'End' })
    const text = createText({ text: 'Back or stop', x: 100, y: 100, width: 900, height: 80 })
    text.paragraphs = [
      {
        runs: [
          { text: 'Back', href: 'show:last-viewed' },
          { text: ' or ' },
          { text: 'stop', href: 'show:end' },
        ],
      },
    ]
    const viewed = createText({ text: 'Viewed', x: 100, y: 300, width: 300, height: 80 })
    viewed.link = { show: 'last-viewed' }
    const end = createText({ text: 'End', x: 100, y: 500, width: 300, height: 80 })
    end.link = { show: 'end' }
    doc.pages[0]!.elements.push(text, viewed, end)
    const jumps = async (bytes: Uint8Array) =>
      [
        ...(await openPptx(bytes)).deck.slides[0]!.originalXml.matchAll(
          /hlinkshowjump\?jump=(\w+)/g,
        ),
      ].map((m) => m[1])
    const links = ['lastslideviewed', 'endshow', 'lastslideviewed', 'endshow']
    const { bytes } = await exportPptx(doc)
    expect(await jumps(bytes)).toEqual(links)
    const { doc: back, report, source } = await importPptx(bytes)
    expect(report.items.some((i) => i.code === 'link.action')).toBe(false)
    const [t, v, e] = back.pages[0]!.elements as TextElement[]
    expect(t!.paragraphs![0]!.runs.map((r) => r.href)).toEqual([
      'show:last-viewed',
      undefined,
      'show:end',
    ])
    expect(v!.link).toEqual({ show: 'last-viewed' })
    expect(e!.link).toEqual({ show: 'end' })
    // boxes changed here are written again, their links with them
    const base = { bytes, source, snapshot: structuredClone(back) }
    t!.fontSize += 4
    for (const box of [v!, e!]) box.text += '!'
    expect(await jumps((await savePptxOnto(back, base)).bytes)).toEqual(links)
  })
})

describe('pptx layouts and placeholder roles import', () => {
  it('the deck keeps its layouts, each slide its layout, placeholders their roles', async () => {
    const bytes = new Uint8Array(
      readFileSync(resolve(repo, 'packages/pptx-engine/tests/fixtures/01_standard_business.pptx')),
    )
    const { doc } = await importPptx(bytes)
    expect(doc.layouts!.length).toBeGreaterThan(3)
    const names = doc.layouts!.map((l) => l.name)
    expect(names).toContain('Title Slide')
    const titleSlide = doc.layouts!.find((l) => l.name === 'Title Slide')!
    expect(titleSlide.placeholders.map((p) => p.role)).toEqual(['title', 'subtitle'])
    expect(doc.pages[0]!.layout).toBe(titleSlide.id)
    const roles = doc.pages[0]!.elements.flatMap((e) =>
      e.type === 'text' && e.placeholder ? [e.placeholder] : [],
    )
    expect(roles).toContain('title')
  })

  it('an empty placeholder imports as an empty box of its role, to show its prompt', async () => {
    const zip = unzipSync(
      new Uint8Array(
        readFileSync(
          resolve(repo, 'packages/pptx-engine/tests/fixtures/01_standard_business.pptx'),
        ),
      ),
    )
    // the title slide's subtitle, emptied; a footer placeholder, empty (no role: dropped)
    const footer =
      '<p:sp><p:nvSpPr><p:cNvPr id="40" name="Footer"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>' +
      '<p:nvPr><p:ph type="ftr" sz="quarter" idx="11"/></p:nvPr></p:nvSpPr><p:spPr/>' +
      '<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="en-US"/></a:p></p:txBody></p:sp>'
    const path = 'ppt/slides/slide1.xml'
    zip[path] = strToU8(
      strFromU8(zip[path]!)
        .replace(
          /(<p:ph type="subTitle" idx="1"\/>[\s\S]*?<p:txBody>[\s\S]*?<a:lstStyle\/>)[\s\S]*?(<\/p:txBody>)/,
          '$1<a:p><a:endParaRPr lang="en-US"/></a:p>$2',
        )
        .replace('</p:spTree>', `${footer}</p:spTree>`),
    )
    const { doc, source } = await importPptx(zipSync(zip))
    const page = doc.pages[0]!
    const texts = page.elements.flatMap((e) =>
      e.type === 'text' && !e.master ? [[e.placeholder, e.text]] : [],
    )
    expect(texts).toContainEqual(['subtitle', ''])
    expect(texts.filter(([, t]) => !t)).toHaveLength(1)
    // it is the slide's shape, kept by a save
    const subtitle = page.elements.find((e) => e.type === 'text' && e.placeholder === 'subtitle')!
    expect(source.pages[page.id]!.elements[subtitle.id]).toHaveLength(1)
  })

  it('an empty placeholder never saves its prompt as text, to .pptx or .glad', async () => {
    const zip = unzipSync(
      new Uint8Array(
        readFileSync(
          resolve(repo, 'packages/pptx-engine/tests/fixtures/01_standard_business.pptx'),
        ),
      ),
    )
    const path = 'ppt/slides/slide1.xml'
    zip[path] = strToU8(
      strFromU8(zip[path]!).replace(
        /(<p:ph type="subTitle" idx="1"\/>[\s\S]*?<p:txBody>[\s\S]*?<a:lstStyle\/>)[\s\S]*?(<\/p:txBody>)/,
        '$1<a:p><a:endParaRPr lang="en-US"/></a:p>$2',
      ),
    )
    const bytes = zipSync(zip)
    const { doc, source } = await importPptx(bytes)
    const prompt = /Click to add/
    const subtitleText = (d: typeof doc) =>
      d.pages[0]!.elements.flatMap((e) =>
        e.type === 'text' && e.placeholder === 'subtitle' ? [e.text] : [],
      )
    // .glad: an empty box, no prompt
    const glad = serializeDoc(doc)
    expect(glad).not.toMatch(prompt)
    expect(subtitleText(parseGladOfficeFile(glad))).toEqual([''])
    // a new .pptx leaves it out (as Export leaves out every empty placeholder)
    const exported = unzipSync((await exportPptx(doc)).bytes)
    for (const [name, data] of Object.entries(exported))
      if (name.endsWith('.xml')) expect(strFromU8(data), name).not.toMatch(prompt)
    // saved onto the original with the slide changed, it stays the empty placeholder it was
    doc.pages[0]!.elements.push(createText({ text: 'Added', x: 10, y: 10 }))
    const saved = await savePptxOnto(doc, {
      bytes,
      source,
      snapshot: (() => {
        const before = structuredClone(doc)
        before.pages[0]!.elements.pop()
        return before
      })(),
    })
    const xml = strFromU8(unzipSync(saved.bytes)[path]!)
    expect(xml).not.toMatch(prompt)
    const sub =
      /<p:sp>(?:(?!<\/p:sp>)[\s\S])*?<p:ph type="subTitle" idx="1"\/>[\s\S]*?<\/p:sp>/.exec(
        xml,
      )?.[0]
    expect(sub).toBeDefined()
    expect(sub).not.toContain('<a:t>')
    expect(subtitleText((await importPptx(saved.bytes)).doc)).toEqual([''])
  })
})

describe('text highlight', () => {
  it('a highlighted run round-trips as <a:highlight>', async () => {
    const { createDocument, createText, styleRange } = await import('@gladoffice/artboard/model')
    const doc = createDocument({ width: 1920, height: 1080, name: 'Highlight' })
    const el = createText({ text: 'Mark this word' })
    styleRange(el, 5, 9, { highlight: '#ffff00' })
    doc.pages[0]!.elements.push(el)
    const { bytes } = await exportPptx(doc)
    const back = (await importPptx(bytes)).doc.pages[0]!.elements[0] as TextElement
    const runs = back.paragraphs![0]!.runs
    expect(runs.find((r) => r.text === 'this')).toMatchObject({ highlight: '#ffff00' })
    expect(runs.find((r) => r.text.startsWith('Mark'))!.highlight).toBeUndefined()
  })

  it("a text box's Highlight is written on its runs, a run's own over it", async () => {
    const { createDocument, createText, styleRange } = await import('@gladoffice/artboard/model')
    const doc = createDocument({ width: 1920, height: 1080, name: 'Highlight' })
    const el = createText({ text: 'Mark this word', backgroundColor: '#ffff00' })
    styleRange(el, 5, 9, { highlight: '#00ff00' })
    doc.pages[0]!.elements.push(el)
    const { bytes } = await exportPptx(doc)
    const back = (await importPptx(bytes)).doc.pages[0]!.elements[0] as TextElement
    const runs = back.paragraphs![0]!.runs
    expect(runs.map((r) => [r.text, r.highlight])).toEqual([
      ['Mark ', '#ffff00'],
      ['this', '#00ff00'],
      [' word', '#ffff00'],
    ])
  })
})

describe('text direction and columns', () => {
  it('vertical text and columns round-trip through PowerPoint', async () => {
    const { createDocument, createText } = await import('@gladoffice/artboard/model')
    const doc = createDocument({ width: 1920, height: 1080, name: 'Direction' })
    doc.pages[0]!.elements.push(
      createText({ text: 'Up', vertical: 'vert270', autoHeight: false, width: 200, height: 600 }),
      createText({
        text: 'One two three four',
        columns: 2,
        columnGap: 40,
        autoHeight: false,
        y: 600,
        width: 800,
        height: 300,
      }),
    )
    const { bytes } = await exportPptx(doc)
    const xml = (await openPptx(bytes)).deck.slides[0]!.elements.map((e) => e.anchor.originalXml)
    expect(xml.join('')).toContain('vert="vert270"')
    expect(xml.join('')).toMatch(/numCol="2" spcCol="254000"/)
    const { doc: back, report } = await importPptx(bytes)
    expect(report.compat).toEqual([])
    const [a, b] = back.pages[0]!.elements as TextElement[]
    expect(a).toMatchObject({ vertical: 'vert270', autoHeight: false })
    expect(b).toMatchObject({ columns: 2, columnGap: 40, autoHeight: false })
  })
})

describe('date fields', () => {
  it('a moved time field shows and saves its time format', async () => {
    const fixture = unzipSync(
      new Uint8Array(
        readFileSync(resolve(repo, 'packages/pptx-artboard/tests/fixtures/time-field.pptx')),
      ),
    )
    const now = new Date(2026, 9, 12, 13, 45, 27)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(now)
    try {
      const formats: Array<[string, Intl.DateTimeFormatOptions]> = [
        [
          'datetime8',
          {
            year: 'numeric',
            month: 'numeric',
            day: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
            hour12: true,
          },
        ],
        [
          'datetime9',
          {
            year: 'numeric',
            month: 'numeric',
            day: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
            second: '2-digit',
            hour12: true,
          },
        ],
        ['datetime10', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }],
        ['datetime11', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }],
        ['datetime12', { hour: 'numeric', minute: '2-digit', hour12: true }],
        ['datetime13', { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true }],
      ]
      for (const [fieldType, options] of formats) {
        const bytes = zipSync({
          ...fixture,
          'ppt/slides/slide1.xml': strToU8(
            strFromU8(fixture['ppt/slides/slide1.xml']!).replace(
              'type="datetime10"',
              `type="${fieldType}"`,
            ),
          ),
        })
        const opened = await importPptx(bytes)
        const box = opened.doc.pages[0]!.elements[0] as TextElement
        expect(box).toMatchObject({ field: 'date', fieldType, text: '13:45' })
        const snapshot = structuredClone(opened.doc)
        box.x += 10
        const saved = await savePptxOnto(opened.doc, { bytes, source: opened.source, snapshot })
        const expected = now.toLocaleString(undefined, options)
        const exported = await exportPptx(opened.doc)
        // moved, the field keeps the words PowerPoint left in it; an export writes its own
        for (const [file, text] of [
          [saved.bytes, '13:45'],
          [exported.bytes, expected],
        ] as const) {
          const back = (await importPptx(file)).doc.pages[0]!.elements[0] as TextElement
          expect(back, fieldType).toMatchObject({ fieldType, text })
          expect(withPageNumber(back, 1).text, fieldType).toBe(expected)
          const shape = (await openPptx(file)).deck.slides[0]!.elements[0] as PptxText
          expect(shape.text!.paragraphs[0]!.runs[0], fieldType).toMatchObject({
            field: fieldType,
            text,
          })
        }
      }
    } finally {
      vi.useRealTimers()
    }
  })

  it('a date field round-trips through PowerPoint', async () => {
    const { createDocument, createText } = await import('@gladoffice/artboard/model')
    const doc = createDocument({ width: 1920, height: 1080, name: 'Dates' })
    doc.pages[0]!.elements.push({ ...createText({ text: '' }), field: 'date' })
    const { bytes } = await exportPptx(doc)
    const xml = (await openPptx(bytes)).deck.slides[0]!.elements.map(
      (e) => e.anchor.originalXml,
    ).join('')
    expect(xml).toContain('type="datetime1"')
    const back = (await importPptx(bytes)).doc.pages[0]!.elements[0] as TextElement
    expect(back.field).toBe('date')
  })

  // LibreOffice's numfmt.pptx: a moved time field (datetime10) came back as a date
  it('a date field keeps its PowerPoint format when its box is saved', async () => {
    const { createDocument, createText } = await import('@gladoffice/artboard/model')
    const doc = createDocument({ width: 1920, height: 1080, name: 'Times' })
    doc.pages[0]!.elements.push({
      ...createText({ text: '' }),
      field: 'date',
      fieldType: 'datetime10',
    })
    const { bytes } = await exportPptx(doc)
    const opened = await importPptx(bytes)
    const box = opened.doc.pages[0]!.elements[0] as TextElement
    expect(box).toMatchObject({ field: 'date', fieldType: 'datetime10' })
    const snapshot = structuredClone(opened.doc)
    box.x += 10
    const saved = await savePptxOnto(opened.doc, { bytes, source: opened.source, snapshot })
    const xml = (await openPptx(saved.bytes)).deck.slides[0]!.elements.map(
      (e) => e.anchor.originalXml,
    ).join('')
    expect(xml).toContain('type="datetime10"')
  })
})

describe('bullets and numbering', () => {
  it('PowerPoint fixture markers survive import and glad save', async () => {
    const { doc } = await importPptx(
      new Uint8Array(
        readFileSync(resolve(repo, 'fixtures/slides/02-text-autofit-columns-bullets.pptx')),
      ),
    )
    const flat = (els: (typeof doc.pages)[0]['elements']): TextElement[] =>
      els.flatMap((e) => (e.type === 'group' ? flat(e.children) : e.type === 'text' ? [e] : []))
    const boxes = flat(doc.pages[2]!.elements)
    const bullets = boxes.find((e) => e.text.startsWith('Custom character'))!
    const numbers = boxes.find((e) => e.text.startsWith('Arabic with'))!
    // PowerPoint PDF page 3: check, 12 pt dash, Courier hollow circle, picture, buNone.
    const markers = bullets.paragraphs!.map((p) => p.marker)
    expect(markers.map((m) => m?.text)).toEqual(['➤', '✓', '–', 'o', '', ''])
    expect(markers[0]).toMatchObject({ color: '#e07a1f', fontSize: 40 })
    expect(markers[1]).toMatchObject({ color: '#0b7a75' })
    expect(markers[2]).toMatchObject({ fontFamily: 'Arial', fontSize: 24, x: 72, indent: 126 })
    expect(markers[3]).toMatchObject({ fontFamily: 'Courier New', x: 144, indent: 198 })
    expect(markers[4]!.image).toMatch(/^data:image\/png;base64,/)
    expect(markers[4]).toMatchObject({ height: 36 })
    expect(numbers.paragraphs!.map((p) => p.marker?.text)).toEqual([
      '1.',
      '2.',
      '(a)',
      '(b)',
      '3.',
      'IV.',
      'V.',
      '①',
      '②',
    ])
    const restored = parseGladOfficeFile(serializeDoc(doc))!
    expect(
      flat(restored.pages[2]!.elements).find((e) => e.text === bullets.text)!.paragraphs,
    ).toEqual(bullets.paragraphs)
    const parts = unzipSync(
      new Uint8Array(
        readFileSync(resolve(repo, 'fixtures/slides/02-text-autofit-columns-bullets.pptx')),
      ),
    )
    parts['ppt/slides/slide3.xml'] = strToU8(
      strFromU8(parts['ppt/slides/slide3.xml']!).replace(
        '<a:buSzPts val="2000"/>',
        '<a:buSzPct val="75000"/>',
      ),
    )
    const scaled = (await importPptx(zipSync(parts))).doc
    expect(
      flat(scaled.pages[2]!.elements).find((e) => e.text === bullets.text)!.paragraphs![0]!.marker!
        .fontSize,
    ).toBe(24)
  })

  it('PowerPoint master bodyStyle markers retain each level', async () => {
    const { doc } = await importPptx(
      new Uint8Array(readFileSync(resolve(repo, 'fixtures/slides/01-masters-layouts.pptx'))),
    )
    const flat = (els: (typeof doc.pages)[0]['elements']): TextElement[] =>
      els.flatMap((e) => (e.type === 'group' ? flat(e.children) : e.type === 'text' ? [e] : []))
    const markers = flat(doc.pages[1]!.elements)
      .flatMap((e) => e.paragraphs ?? [])
      .filter((p) => p.level)
      .map((p) => p.marker)
    expect(markers).toContainEqual(
      expect.objectContaining({ text: '–', color: '#e07a1f', x: 72, indent: 117 }),
    )
    expect(markers).toContainEqual(
      expect.objectContaining({ text: '•', fontSize: 48, x: 144, indent: 180 }),
    )
  })

  const fixture = (name: string) =>
    new Uint8Array(readFileSync(resolve(repo, 'fixtures/slides', name)))
  type Elements = Awaited<ReturnType<typeof importPptx>>['doc']['pages'][0]['elements']
  const texts = (els: Elements): TextElement[] =>
    els.flatMap((e) => (e.type === 'group' ? texts(e.children) : e.type === 'text' ? [e] : []))

  it('imported markers count as PowerPoint numbered them', async () => {
    for (const name of readdirSync(resolve(repo, 'fixtures/slides')).filter((f) =>
      f.endsWith('.pptx'),
    )) {
      const { doc } = await importPptx(fixture(name))
      for (const page of doc.pages)
        for (const el of texts(page.elements)) {
          if (!el.paragraphs?.some((p) => p.marker)) continue
          const live = paragraphMarkers(el.paragraphs)
          el.paragraphs.forEach((p, i) => {
            if (p.marker) expect(live[i], `${name}: ${el.text}`).toBe(p.marker.text)
          })
        }
    }
  })

  it('a soft line break inside a numbered paragraph keeps the count', async () => {
    const parts = unzipSync(fixture('02-text-autofit-columns-bullets.pptx'))
    parts['ppt/slides/slide3.xml'] = strToU8(
      strFromU8(parts['ppt/slides/slide3.xml']!).replace(
        'Arabic with period: 1.</a:t></a:r>',
        'Arabic with period: 1.</a:t></a:r><a:br><a:rPr lang="en-US" sz="1600"/></a:br><a:r><a:rPr lang="en-US" sz="1600"/><a:t>second line</a:t></a:r>',
      ),
    )
    const bytes = zipSync(parts)
    const opened = await importPptx(bytes)
    const find = (doc: typeof opened.doc) =>
      texts(doc.pages[2]!.elements).find((e) => e.text.startsWith('Arabic with'))!
    const el = find(opened.doc)
    expect(paragraphMarkers(el.paragraphs!).slice(0, 4)).toEqual(['1.', '', '2.', '(a)'])
    // saved after an edit, the second line stays in its numbered paragraph
    const snapshot = structuredClone(opened.doc)
    el.paragraphs!.splice(2, 1)
    el.text = el.paragraphs!.map((p) => p.runs.map((r) => r.text).join('')).join('\n')
    const saved = await savePptxOnto(opened.doc, { bytes, source: opened.source, snapshot })
    const back = find((await importPptx(saved.bytes)).doc)
    expect(back.paragraphs!.map((p) => p.runs.map((r) => r.text).join(''))[1]).toBe('second line')
    expect(paragraphMarkers(back.paragraphs!).slice(0, 4)).toEqual(['1.', '', '(a)', '(b)'])
  })

  it("an edited imported list saves each paragraph's marker", async () => {
    const bytes = fixture('02-text-autofit-columns-bullets.pptx')
    const opened = await importPptx(bytes)
    const snapshot = structuredClone(opened.doc)
    const boxes = texts(opened.doc.pages[2]!.elements)
    const numbers = boxes.find((e) => e.text.startsWith('Arabic with'))!
    const bullets = boxes.find((e) => e.text.startsWith('Custom character'))!
    // delete "2." and change a bullet's text
    numbers.paragraphs!.splice(1, 1)
    numbers.text = numbers.paragraphs!.map((p) => p.runs.map((r) => r.text).join('')).join('\n')
    bullets.paragraphs![0]!.runs = [{ ...bullets.paragraphs![0]!.runs[0]!, text: 'Edited' }]
    bullets.text = bullets.paragraphs!.map((p) => p.runs.map((r) => r.text).join('')).join('\n')
    const saved = await savePptxOnto(opened.doc, { bytes, source: opened.source, snapshot })
    const xml = strFromU8(unzipSync(saved.bytes)['ppt/slides/slide3.xml']!)
    expect(xml).toContain('<a:buAutoNum type="alphaLcParenBoth"/>')
    expect(xml).toContain('<a:buAutoNum type="romanUcPeriod" startAt="4"/>')
    expect(xml).toContain('<a:buAutoNum type="circleNumDbPlain"/>')
    const back = texts((await importPptx(saved.bytes)).doc.pages[2]!.elements)
    const n2 = back.find((e) => e.text.startsWith('Arabic with'))!
    expect(paragraphMarkers(n2.paragraphs!)).toEqual([
      '1.',
      '(a)',
      '(b)',
      '2.',
      'IV.',
      'V.',
      '①',
      '②',
    ])
    n2.paragraphs!.forEach((p, i) => {
      const { x, indent, color } = numbers.paragraphs![i]!.marker!
      expect(p.marker, `numbers ${i}`).toMatchObject({ x, indent, color })
    })
    const b2 = back.find((e) => e.text.startsWith('Edited'))!
    // the picture bullet stays a picture
    expect(b2.paragraphs!.map((p) => p.marker?.text)).toEqual(['➤', '✓', '–', 'o', '', ''])
    expect(b2.paragraphs![4]!.marker!.image).toMatch(/^data:image\/png;base64,/)
    expect(b2.paragraphs![0]!.marker).toMatchObject({ color: '#e07a1f', fontSize: 40 })
    expect(b2.paragraphs![1]!.marker).toMatchObject({ color: '#0b7a75' })
    expect(b2.paragraphs![2]!.marker).toMatchObject({ fontFamily: 'Arial', x: 72, indent: 126 })
    expect(b2.paragraphs![3]!.marker).toMatchObject({
      fontFamily: 'Courier New',
      x: 144,
      indent: 198,
    })
  })

  it('bullets and numbering round-trip through PowerPoint', async () => {
    const { createDocument, createText } = await import('@gladoffice/artboard/model')
    const doc = createDocument({ width: 1920, height: 1080, name: 'Lists' })
    doc.pages[0]!.elements.push(
      createText({
        text: 'One\nTwo',
        listStyle: 'bullet',
        bulletChar: '➢',
        bulletColor: '#c00000',
        bulletSize: 120,
      }),
      createText({
        text: 'Alpha\nBeta',
        y: 400,
        listStyle: 'number',
        numberStyle: 'romanUcPeriod',
        numberStart: 4,
      }),
    )
    const { bytes } = await exportPptx(doc)
    const [a, b] = (await importPptx(bytes)).doc.pages[0]!.elements as TextElement[]
    expect(a).toMatchObject({
      listStyle: 'bullet',
      bulletChar: '➢',
      bulletColor: '#c00000',
      bulletSize: 120,
    })
    expect(b).toMatchObject({ listStyle: 'number', numberStyle: 'romanUcPeriod', numberStart: 4 })
  })
})
