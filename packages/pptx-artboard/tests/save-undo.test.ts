// SPDX-License-Identifier: Apache-2.0
// Undo after a save brings back what the file had (docs/spec/pptx-mapping.md, One base).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { expect, it } from 'vitest'
import {
  createDocument,
  createShape,
  propagateMasters,
  type ArtboardDocument,
  type CanvasElement,
  type MasterPage,
} from '@gladoffice/artboard/model'
import type { FromSaver } from '@gladoffice/artboard/pptx-saver'
import { ungroupElements } from '@gladoffice/artboard/utils/arrange'
import { exportPptx, importPptx, type PptxBase } from '../src/index'
import { saveHost } from '../src/pptxSaveHost'

const repo = resolve(import.meta.dirname, '../../..')
const read = (path: string) => new Uint8Array(readFileSync(resolve(repo, path)))
const PNG = read('apps/web/public/icon-192.png')
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PRES = 'ppt/presentation.xml'
const MASTER = 'ppt/slideMasters/slideMaster1.xml'
const THEME = 'ppt/theme/theme1.xml'
const slide = (n: number) => `ppt/slides/slide${n}.xml`
const relsOf = (path: string) => path.replace(/([^/]+)$/, '_rels/$1.rels')

type Change = [path: string, from: string | RegExp, to: string]
/** `bytes` with parts of it changed and added; a change that finds nothing is a broken test */
function patched(bytes: Uint8Array, changes: Change[], parts: Record<string, Uint8Array> = {}) {
  const zip = { ...unzipSync(bytes), ...parts }
  for (const [path, from, to] of changes) {
    const xml = strFromU8(zip[path]!)
    const next = xml.replace(from, () => to)
    expect(next, `${path}: ${from}`).not.toBe(xml)
    zip[path] = strToU8(next)
  }
  return zipSync(zip)
}
const fixture = (n: string, ...changes: Change[]) => patched(read(`fixtures/slides/${n}`), changes)
const rel = (path: string, id: string, type: string, target: string): Change => [
  relsOf(path),
  '</Relationships>',
  `<Relationship Id="${id}" Type="${type}" Target="${target}"/></Relationships>`,
]
const inTree = (path: string, xml: string): Change => [path, '</p:spTree>', `${xml}</p:spTree>`]
const PNG_TYPE: Change = [
  '[Content_Types].xml',
  '<Default Extension="xml"',
  '<Default Extension="png" ContentType="image/png"/><Default Extension="xml"',
]

const box = (tag: 'a' | 'p') =>
  `<${tag}:xfrm><a:off x="635000" y="635000"/><a:ext cx="1270000" cy="635000"/></${tag}:xfrm>`
const RECT = '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'
const picture = (id: number, name: string, blip: string, link = '') =>
  `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="${name}">${link}</p:cNvPr><p:cNvPicPr/><p:nvPr/></p:nvPicPr>` +
  `<p:blipFill><a:blip r:embed="${blip}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${box('a')}${RECT}</p:spPr></p:pic>`
const frame = (id: number, name: string, uri: string, inside: string) =>
  `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="${name}"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>` +
  `${box('p')}<a:graphic><a:graphicData uri="${uri}">${inside}</a:graphicData></a:graphic></p:graphicFrame>`
const MC = 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"'

const embedded = () =>
  patched(
    fixture(
      '03-shapes-fills-lines.pptx',
      inTree(
        slide(2),
        frame(
          911,
          'Object 11',
          'http://schemas.openxmlformats.org/presentationml/2006/ole',
          `<p:oleObj name="Worksheet" r:id="rId905" imgW="914400" imgH="914400" progId="Excel.Sheet.12"><p:embed/>${picture(0, '', 'rId903')}</p:oleObj>`,
        ),
      ),
      rel(slide(2), 'rId903', `${REL}/image`, '../media/preview.png'),
      rel(slide(2), 'rId905', `${REL}/package`, '../embeddings/own.bin'),
    ),
    [],
    { 'ppt/media/preview.png': PNG, 'ppt/embeddings/own.bin': strToU8('the embedded workbook') },
  )

const equation = () => {
  const shape = (fill: string, text: string) =>
    `<p:sp><p:nvSpPr><p:cNvPr id="940" name="Maths"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${box('a')}${RECT}${fill}</p:spPr>` +
    `<p:txBody><a:bodyPr wrap="none"/><a:lstStyle/><a:p>${text}</a:p></p:txBody></p:sp>`
  const math =
    '<a14:m><m:oMathPara xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><m:oMath><m:r><m:t>b</m:t></m:r></m:oMath></m:oMathPara></a14:m>'
  const blip =
    '<a:blipFill rotWithShape="1"><a:blip r:embed="rId903"/><a:stretch><a:fillRect/></a:stretch></a:blipFill>'
  return patched(
    fixture(
      '03-shapes-fills-lines.pptx',
      inTree(
        slide(2),
        `<mc:AlternateContent ${MC}><mc:Choice xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main" Requires="a14">${shape('<a:noFill/>', math)}</mc:Choice>` +
          `<mc:Fallback>${shape(blip, '<a:r><a:t> </a:t></a:r>')}</mc:Fallback></mc:AlternateContent>`,
      ),
      rel(slide(2), 'rId903', `${REL}/image`, '../media/maths.png'),
    ),
    [],
    { 'ppt/media/maths.png': PNG },
  )
}

/** slide 1 with a zoom to slide 4 */
const zoomed = () => {
  const uri = 'http://schemas.microsoft.com/office/powerpoint/2016/slidezoom'
  const link = '<a:hlinkClick r:id="rId904" action="ppaction://hlinksldjump"/>'
  return patched(
    fixture(
      '10-notes-sections-links.pptx',
      inTree(
        slide(1),
        `<mc:AlternateContent ${MC}><mc:Choice xmlns:pslz="${uri}" Requires="pslz">` +
          frame(
            909,
            'Slide Zoom 8',
            uri,
            '<pslz:sldZm><pslz:sldZmObj sldId="259" cId="0"><pslz:zmPr id="{00000000-0000-0000-0000-000000000001}" returnToParent="1" transitionDur="1000"/></pslz:sldZmObj></pslz:sldZm>',
          ) +
          `</mc:Choice><mc:Fallback>${picture(909, 'Slide Zoom 8', 'rId903', link)}</mc:Fallback></mc:AlternateContent>`,
      ),
      rel(slide(1), 'rId903', `${REL}/image`, '../media/zoom.png'),
      rel(slide(1), 'rId904', `${REL}/slide`, 'slide4.xml'),
      PNG_TYPE,
    ),
    [],
    { 'ppt/media/zoom.png': PNG },
  )
}

/** slide 2 with a thread of PowerPoint 365 */
const threads = () =>
  patched(
    fixture(
      '09-transitions-animations.pptx',
      rel(
        slide(2),
        'rId970',
        'http://schemas.microsoft.com/office/2018/10/relationships/comments',
        '../comments/modernComment_101_0.xml',
      ),
    ),
    [],
    {
      'ppt/authors.xml': strToU8(
        '<p188:authorLst><p188:author id="{A}" name="Ada" userId="a"/></p188:authorLst>',
      ),
      'ppt/comments/modernComment_101_0.xml': strToU8(
        '<p188:cmLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p188="http://schemas.microsoft.com/office/powerpoint/2018/8/main">' +
          '<p188:cm id="{1}" authorId="{A}" created="2026-12-01T09:00:00.000"><p188:txBody><a:bodyPr/><a:p><a:r><a:t>Why?</a:t></a:r></a:p></p188:txBody></p188:cm></p188:cmLst>',
      ),
    },
  )

/** a classic comment with an extension */
async function commented() {
  const doc = createDocument({ width: 1920, height: 1080, name: 'Comment' })
  doc.pages[0]!.elements = [createShape({ x: 400, y: 200, width: 300, height: 100 })]
  doc.pages[0]!.comments = [
    { id: 'c', author: 'Grace', text: 'Why?', at: '2026-10-01T09:30:00.000Z', x: 300, y: 300 },
  ]
  const { bytes } = await exportPptx(doc)
  const part = Object.keys(unzipSync(bytes)).find((p) => /\/comments\/[^/]+\.xml$/.test(p))!
  const ext = '<p:extLst><p:ext uri="{C676402C-5697-4E1C-873F-D02D1690AC5C}"/></p:extLst></p:cm>'
  return patched(bytes, [[part, '</p:cm>', ext]])
}

type Edit = (doc: ArtboardDocument) => void
const everyOf = (els: CanvasElement[]): CanvasElement[] =>
  els.flatMap((e) => [e, ...(e.type === 'group' ? everyOf(e.children) : [])])
const find = (doc: ArtboardDocument, page: number, name: string) =>
  everyOf(doc.pages[page]!.elements).find((e) => e.name === name)!
/** deletes the objects of a page that `which` names */
const without =
  (page: number, which: (el: CanvasElement) => boolean): Edit =>
  (doc) => {
    const { elements } = doc.pages[page]!
    doc.pages[page]!.elements = elements.filter((e) => e.master || !which(e))
  }
const slideGone =
  (page: number): Edit =>
  (doc) =>
    void doc.pages.splice(page, 1)
const inMasterView =
  (edit: (master: MasterPage) => void): Edit =>
  (doc) => {
    const before = structuredClone(doc.masters!)
    edit(doc.masters!.find((m) => m.kind === 'master')!)
    propagateMasters(doc, before)
  }
/** the only picture on its slide: the import gives an embedded object's picture no name */
const isObject = (el: CanvasElement) => el.type === 'image'
const isChart = (el: CanvasElement) => el.type === 'chart' || el.type === 'image'

/** what is changed, the deck, and the change that is undone after a save */
const ROWS: [what: string, deck: () => Uint8Array | Promise<Uint8Array>, edit: Edit][] = [
  // slides
  [
    'a deleted slide with a click sequence',
    () => fixture('09-transitions-animations.pptx'),
    slideGone(4),
  ],
  [
    'a deleted slide with notes and a hover link',
    () => fixture('10-notes-sections-links.pptx'),
    slideGone(5),
  ],
  ['a deleted slide with threads of PowerPoint 365', threads, slideGone(1)],
  ['a deleted slide that a zoom shows', zoomed, slideGone(3)],
  [
    'a deleted slide that others link to',
    () => fixture('10-notes-sections-links.pptx'),
    slideGone(4),
  ],
  [
    'changed notes with a format',
    () =>
      fixture('10-notes-sections-links.pptx', [
        'ppt/notesSlides/notesSlide6.xml',
        '<a:r><a:t>',
        '<a:r><a:rPr lang="en-US" b="1"/><a:t>',
      ]),
    (doc) => void (doc.pages[1]!.notes = 'Other words'),
  ],
  [
    'another transition',
    () => fixture('09-transitions-animations.pptx'),
    (doc) => void (doc.pages[4]!.transition = { effect: 'push', duration: 500 }),
  ],
  [
    'another layout',
    () => fixture('01-masters-layouts.pptx'),
    (doc) => void (doc.pages[1]!.layout = doc.pages[4]!.layout),
  ],
  [
    'another background',
    () => fixture('01-masters-layouts.pptx'),
    (doc) => void (doc.pages[1]!.background = '#123456'),
  ],
  // objects
  ['a deleted embedded workbook', embedded, without(1, isObject)],
  ['a deleted equation', equation, without(1, (e) => e.name === 'Maths')],
  ['deleted charts', () => fixture('05-charts.pptx'), without(1, isChart)],
  ['a deleted slide with charts', () => fixture('05-charts.pptx'), slideGone(0)],
  [
    'another title and type of a chart',
    () => fixture('05-charts.pptx'),
    (doc) => {
      const chart = doc.pages.flatMap((p) => p.elements).find((e) => e.type === 'chart')
      if (chart?.type !== 'chart') return
      Object.assign(chart.chart, { title: 'Other', type: 'line', grouping: undefined })
    },
  ],
  [
    'a deleted diagram',
    () => fixture('06-smartart.pptx'),
    without(0, (e) => e.type === 'group' || e.type === 'image'),
  ],
  [
    'another colour of a shape in a theme colour',
    () =>
      fixture('03-shapes-fills-lines.pptx', [
        slide(1),
        '<a:solidFill><a:srgbClr val="3A7CA5"/></a:solidFill>',
        '<a:solidFill><a:schemeClr val="accent5"/></a:solidFill>',
      ]),
    (doc) => {
      const oval = find(doc, 0, 'Oval 4')
      if (oval.type === 'shape') oval.fill = '#ff0000'
    },
  ],
  [
    'deleted shapes with patterns and picture fills',
    () => fixture('03-shapes-fills-lines.pptx'),
    without(1, () => true),
  ],
  [
    'deleted text boxes',
    () => fixture('02-text-autofit-columns-bullets.pptx'),
    without(0, () => true),
  ],
  [
    'a row of a table less',
    () => fixture('04-tables.pptx'),
    (doc) => {
      const table = doc.pages[0]!.elements.find((e) => e.type === 'table')
      if (table?.type !== 'table') return
      table.height -= table.rows.pop()!.height
    },
  ],
  ['a deleted table', () => fixture('04-tables.pptx'), without(1, (e) => e.type === 'table')],
  [
    'a group taken apart',
    () => fixture('08-groups-zorder.pptx'),
    (doc) => {
      const page = doc.pages[0]!
      ungroupElements(doc, page, [page.elements.find((e) => e.type === 'group')!.id])
    },
  ],
  ['deleted groups', () => fixture('08-groups-zorder.pptx'), without(1, (e) => e.type === 'group')],
  [
    'a deleted clip',
    () => fixture('11-media-video-audio.pptx'),
    without(1, (e) => e.type === 'media'),
  ],
  [
    'a deleted paragraph with an effect',
    () => fixture('09-transitions-animations.pptx'),
    (doc) => {
      const list = find(doc, 1, 'Content Placeholder 2')
      if (list.type !== 'text') return
      list.paragraphs!.splice(1, 1)
      list.text = list.paragraphs!.map((p) => p.runs.map((r) => r.text).join('')).join('\n')
    },
  ],
  [
    'a deleted shape that starts a click sequence',
    () => fixture('09-transitions-animations.pptx'),
    without(4, (e) => e.name === 'Trigger: Show answer'),
  ],
  [
    'deleted shapes with connectors glued to them',
    () => fixture('03-shapes-fills-lines.pptx'),
    without(4, (e) => e.name === 'Rounded Rectangle 2'),
  ],
  ['a deleted comment', commented, (doc) => void delete doc.pages[0]!.comments],
  // masters and the presentation
  [
    'a deleted picture of the master',
    () =>
      fixture(
        '01-masters-layouts.pptx',
        inTree(MASTER, picture(977, 'Badge', 'rId977')),
        rel(MASTER, 'rId977', `${REL}/image`, '../media/image1.jpg'),
      ),
    inMasterView((m) => (m.page.elements = m.page.elements.filter((e) => e.name !== 'Badge'))),
  ],
  [
    'another background of the master',
    () => fixture('01-masters-layouts.pptx'),
    inMasterView((m) => (m.page.background = '#123456')),
  ],
  [
    'another theme colour',
    () =>
      fixture('01-masters-layouts.pptx', [
        THEME,
        '<a:dk1><a:srgbClr val="1B2430"/>',
        '<a:dk1><a:sysClr val="windowText" lastClr="1B2430"/>',
      ]),
    (doc) => void (doc.theme!.colors.accent2 = '#00ff00'),
  ],
  [
    'another default shape',
    () =>
      fixture('01-masters-layouts.pptx', [
        THEME,
        '<a:spDef><a:spPr/>',
        '<a:spDef><a:spPr><a:solidFill><a:schemeClr val="accent2"/></a:solidFill></a:spPr>',
      ]),
    (doc) => void (doc.defaultShape = { fill: '#ff0000', strokeWidth: 0 }),
  ],
  [
    'a section with another name',
    () => fixture('10-notes-sections-links.pptx'),
    (doc) => void (doc.sections![1]!.name = 'Other'),
  ],
  [
    'moved guides',
    () =>
      patched(read('packages/pptx-engine/tests/fixtures/01_standard_business.pptx'), [
        ['ppt/viewProps.xml', /<p:guideLst>[\s\S]*?<\/p:guideLst>/, ''],
        [
          PRES,
          '</p:presentation>',
          '<p:extLst><p:ext uri="{EFAFB233-063F-42B5-8137-9DF3F51BA10A}"><p15:sldGuideLst xmlns:p15="http://schemas.microsoft.com/office/powerpoint/2012/main">' +
            '<p15:guide id="7" name="Mine" orient="horz" pos="2160" userDrawn="1"><p15:clr><a:srgbClr val="00FF00"/></p15:clr></p15:guide>' +
            '</p15:sldGuideLst></p:ext></p:extLst></p:presentation>',
        ],
      ]),
    (doc) => void (doc.guides = [{ orient: 'v', pos: 100 }]),
  ],
  [
    'a deleted custom show',
    () =>
      fixture('10-notes-sections-links.pptx', [
        PRES,
        '<p:defaultTextStyle>',
        '<p:custShowLst><p:custShow name="Short" id="3"><p:sldLst><p:sld r:id="rId9"/></p:sldLst><p:extLst><p:ext uri="{X}"/></p:extLst></p:custShow></p:custShowLst><p:defaultTextStyle>',
      ]),
    (doc) => void delete doc.customShows,
  ],
  [
    'another slide size',
    () =>
      fixture('10-notes-sections-links.pptx', [
        PRES,
        'cy="6858000"/><p:notesSz',
        'cy="6858000" type="screen16x9"/><p:notesSz',
      ]),
    (doc) => void (doc.width -= 200),
  ],
]

type Saved = Extract<FromSaver, { kind: 'saved' }>
/** a deck open in the editor, with its save worker; `fresh`: another worker for the same deck */
async function open(bytes: Uint8Array) {
  const { doc, source } = await importPptx(bytes)
  const base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
  return { doc, ...saver(base), fresh: () => saver(base) }
}
function saver(base: PptxBase) {
  const asked: string[] = []
  const waiting = new Map<number, (message: FromSaver) => void>()
  const handle: ReturnType<typeof saveHost> = saveHost((message) => {
    if (message.kind !== 'picture') return waiting.get(message.id)?.(message)
    asked.push(message.src)
    const picture = { bytes: PNG, ext: 'png' }
    queueMicrotask(() => handle({ kind: 'picture', id: message.id, picture }))
  })
  handle({ kind: 'open', base: structuredClone(base) })
  const save = (now: ArtboardDocument) =>
    new Promise<Saved>((done, fail) => {
      const id = waiting.size
      waiting.set(id, (m) =>
        m.kind === 'saved' ? done(m) : fail(new Error(m.kind === 'failed' ? m.message : m.kind)),
      )
      const copied = new Map<string, string>()
      handle({ kind: 'save', id, doc: structuredClone(now), copied, region: 'US' })
    })
  return { asked, save }
}

/** the parts in which two files differ, but for the presentation's properties; `text`: what of a
 * part counts */
function differing(a: Uint8Array, b: Uint8Array, text = (part: string) => part): string[] {
  const [one, two] = [unzipSync(a), unzipSync(b)]
  const of = (part: Uint8Array) => text(strFromU8(part, true))
  return [...new Set([...Object.keys(one), ...Object.keys(two)])].filter(
    (path) =>
      path !== 'ppt/presProps.xml' && (!one[path] || !two[path] || of(one[path]) !== of(two[path])),
  )
}
/** a shape or section written anew has a random id in each save */
const withoutIds = (part: string) =>
  part.replace(/\{[\dA-F]{8}(?:-[\dA-F]{4}){3}-[\dA-F]{12}\}/gi, '')

// each deck also gets a change that stays, in the presentation's properties, or the last save
// would only hand out the opened file
it.each(ROWS)('%s, saved and undone, is in the file as it was opened', async (_, deck, edit) => {
  const { doc, save, fresh } = await open(await deck())
  const before: ArtboardDocument = { ...structuredClone(doc), show: { loop: true } }
  edit(doc)
  expect({ ...doc, show: before.show }, 'the edit found what it changes').not.toEqual(before)
  const edited = await save(doc)
  const undone = await save(before)
  const never = await fresh().save(before)
  expect(differing(edited.bytes, never.bytes), 'the edit is in the file').not.toEqual([])
  expect(differing(undone.bytes, never.bytes)).toEqual([])
  expect(undone).toMatchObject({ skipped: 0, effects: [], workbooks: 0, pictures: 0 })
})

it.each(ROWS)('%s, saved, undone and redone, is as in a first save', async (_, deck, edit) => {
  const { doc, save, fresh } = await open(await deck())
  const before: ArtboardDocument = { ...structuredClone(doc), show: { loop: true } }
  edit(doc)
  await save(doc)
  await save(before)
  const redone = await save(doc)
  const first = await fresh().save(doc)
  expect(differing(redone.bytes, first.bytes, withoutIds)).toEqual([])
})

it('the same document again is the file of the last save, and asks for no picture', async () => {
  const { doc, asked, save } = await open(embedded())
  Object.assign(doc.pages[1]!.elements.find(isObject)!, { radius: 30 })
  const copy = await save(doc)
  const drawn = asked.length
  expect(drawn).toBeGreaterThan(0)
  expect((await save(doc)).bytes).toEqual(copy.bytes)
  expect(asked).toHaveLength(drawn)
})

it('a loss is named once, also after its slide moved', async () => {
  const { doc, save } = await open(embedded())
  Object.assign(doc.pages[1]!.elements.find(isObject)!, { radius: 30 })
  expect((await save(doc)).pictures).toBe(1)
  expect((await save(doc)).pictures).toBe(0)
  doc.pages.push(...doc.pages.splice(0, 1))
  expect((await save(doc)).pictures).toBe(0)
})

it('groups in a group taken apart in one save leave their shapes as the file has them', async () => {
  const bytes = fixture('08-groups-zorder.pptx')
  const { doc, save } = await open(bytes)
  const page = doc.pages[0]!
  const xmlOf = (file: Uint8Array) => strFromU8(unzipSync(file)[slide(1)]!)
  const was = xmlOf(bytes)
  // a shape with text is a group on the page only
  const groups = /<p:nvGrpSpPr><p:cNvPr id="\d+" name="([^"]+)"/g
  for (const [, name] of was.matchAll(groups))
    ungroupElements(doc, page, [page.elements.find((e) => e.name === name)!.id])
  const now = xmlOf((await save(doc)).bytes)
  // a shape written from the model has no `p:style`
  expect(now.match(/<p:style>/g)).toHaveLength(was.match(/<p:style>/g)!.length)
  expect(now).not.toContain('<p:grpSp>')
})
