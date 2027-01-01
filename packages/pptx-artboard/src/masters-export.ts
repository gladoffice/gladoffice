// SPDX-License-Identifier: Apache-2.0
// The deck's slide master and layouts as PowerPoint parts (docs/spec/pptx-mapping.md,
// Slide master and layouts on export): written with the slide writers onto scratch slides
// whose shapes and backgrounds become the master and layout parts.
import {
  graphics,
  layoutGraphics,
  masterOf,
  type ArtboardDocument,
  type CanvasElement,
  type DocTheme,
  type MasterPage,
  type PlaceholderRole,
  type TextElement,
} from '@gladoffice/artboard/model'
import {
  createBlankPptx,
  deleteSlide,
  escapeXmlAttr,
  escapeXmlText,
  insertBlankSlide,
  openPptx,
  savePptx,
  setSlideSize,
  type OpenedPptx,
} from '@gladoffice/pptx-engine'
import {
  background,
  backgroundImage,
  writeElements,
  type ExportNotice,
  type LoadImage,
  type PlaceholderSlot,
} from './export'
import { writeTheme } from './theme'
import { emu, hexColor, ptFromPx } from './units'

/** the `<p:ph>` each placeholder role is written as, on layouts and slides alike */
const SLOTS: Record<PlaceholderRole, { type: string; idx: string }> = {
  title: { type: 'title', idx: '' },
  body: { type: 'body', idx: '1' },
  body2: { type: 'body', idx: '2' },
  heading: { type: 'body', idx: '3' },
  heading2: { type: 'body', idx: '4' },
  subtitle: { type: 'subTitle', idx: '5' },
}

/** a layout as written: its part, the boxes its placeholders are and what it draws */
interface LayoutPart {
  path: string
  boxes: Map<PlaceholderRole, TextElement>
  /** the shapes a slide on it shows (master's unless hidden, then its own), compared */
  drawn: string
}

export const NS =
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
  'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
export const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
export const LAYOUT_TYPE =
  'application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml'

export const isPlaceholder = (el: CanvasElement): el is TextElement =>
  el.type === 'text' && !!el.placeholder

/** shapes as compared with what a layout draws: ids, locks and marks aside, in any order */
export function drawnKey(els: CanvasElement[]): string {
  return JSON.stringify(
    els
      .map((el) =>
        JSON.stringify(el, (k, v: unknown) =>
          ['id', 'locked', 'master', 'diagramParts'].includes(k) ? undefined : v,
        ),
      )
      .sort(),
  )
}

const ALIGN: Record<string, string> = { left: 'l', center: 'ctr', right: 'r', justify: 'just' }

function colorXml(css: string): string {
  const hex = hexColor(css)
  if (!hex) return ''
  const alpha = hex.length === 9 ? Math.round((parseInt(hex.slice(7), 16) / 255) * 100000) : null
  return alpha === null || alpha >= 100000
    ? `<a:solidFill><a:srgbClr val="${hex.slice(1, 7)}"/></a:solidFill>`
    : `<a:solidFill><a:srgbClr val="${hex.slice(1, 7)}"><a:alpha val="${alpha}"/></a:srgbClr></a:solidFill>`
}

/** the font slots: theme references for the theme's font, else the family itself */
function fontXml(family: string, theme: string, ref: 'mj' | 'mn'): string {
  if (family === theme)
    return `<a:latin typeface="+${ref}-lt"/><a:ea typeface="+${ref}-ea"/><a:cs typeface="+${ref}-cs"/>`
  const f = escapeXmlAttr(family)
  return `<a:latin typeface="${f}"/><a:ea typeface="${f}"/><a:cs typeface="${f}"/>`
}

/** a paragraph level's properties: the box's alignment, size, weight, italic, colour, font */
function levelXml(
  level: number,
  el: TextElement,
  look: { color?: boolean; font?: string },
  full: boolean,
): string {
  const rpr =
    `<a:defRPr sz="${Math.round(ptFromPx(el.fontSize) * 100)}" b="${el.fontWeight >= 600 ? 1 : 0}" i="${el.italic ? 1 : 0}">` +
    (look.color ? colorXml(el.color) : '') +
    (look.font ?? '') +
    '</a:defRPr>'
  // a master's styles say everything a slide might leave out: no list, no spacing
  const spacing = full
    ? `<a:lnSpc><a:spcPct val="${Math.round((el.lineHeight / 1.2) * 100000)}"/></a:lnSpc>` +
      '<a:spcBef><a:spcPts val="0"/></a:spcBef><a:spcAft><a:spcPts val="0"/></a:spcAft><a:buNone/>'
    : ''
  const indents = full ? ' marL="0" indent="0"' : ''
  return `<a:lvl${level}pPr${indents} algn="${ALIGN[el.align] ?? 'l'}">${spacing}${rpr}</a:lvl${level}pPr>`
}

/** a master's or layout's placeholder: its box, insets and anchor, the prompt, its style */
export function placeholderXml(el: TextElement, spid: number, lstStyle: string): string {
  const slot = SLOTS[el.placeholder!]
  const ph = `<p:ph type="${slot.type}"` + (slot.idx ? ` idx="${slot.idx}"` : '') + '/>'
  const rot = el.rotation ? ` rot="${Math.round(el.rotation * 60000)}"` : ''
  const i = el.insets ?? { l: 0, t: 0, r: 0, b: 0 }
  const anchor = el.verticalAlign === 'middle' ? 'ctr' : el.verticalAlign === 'bottom' ? 'b' : 't'
  return (
    `<p:sp><p:nvSpPr><p:cNvPr id="${spid}" name="${escapeXmlAttr(`${el.placeholder} ${spid}`)}"/>` +
    `<p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr>${ph}</p:nvPr></p:nvSpPr>` +
    `<p:spPr><a:xfrm${rot}><a:off x="${emu(el.x)}" y="${emu(el.y)}"/>` +
    `<a:ext cx="${emu(el.width)}" cy="${emu(el.height)}"/></a:xfrm></p:spPr>` +
    `<p:txBody><a:bodyPr wrap="square" lIns="${emu(i.l)}" tIns="${emu(i.t)}" rIns="${emu(i.r)}" bIns="${emu(i.b)}" anchor="${anchor}"><a:noAutofit/></a:bodyPr>` +
    lstStyle +
    `<a:p><a:r><a:rPr lang="en-US"/><a:t>${escapeXmlText(el.text)}</a:t></a:r></a:p></p:txBody></p:sp>`
  )
}

/** the part's slide, as the scratch deck wrote it: its namespaces, background, shapes */
export function scratch(opened: OpenedPptx, index: number) {
  const path = opened.deck.slides[index]!.path
  const xml = opened.archive.readText(path) ?? ''
  const root = /<p:sld\b([^>]*)>/.exec(xml)?.[1] ?? ''
  const ns = [...root.matchAll(/\sxmlns:(\w+)="[^"]*"/g)]
    .filter((m) => !['a', 'r', 'p'].includes(m[1]!))
    .map((m) => m[0])
    .join('')
  const bg = /<p:bg>[\s\S]*?<\/p:bg>/.exec(xml)?.[0] ?? ''
  const tree = /<p:spTree>[\s\S]*<\/p:spTree>/.exec(xml)?.[0] ?? ''
  const spids = [...tree.matchAll(/<p:cNvPr id="(\d+)"/g)].map((m) => Number(m[1]))
  const rels = opened.archive.readText(path.replace(/([^/]+)$/, '_rels/$1.rels')) ?? ''
  // what a part keeps of the slide's relationships: pictures, media, links
  const kept = [...rels.matchAll(/<Relationship\b[^>]*\/>/g)]
    .map((m) => m[0])
    .filter((r) => !/\/(slideLayout|notesSlide|comments)"/.test(r))
  return { ns, bg, tree, next: Math.max(1, ...spids) + 1, rels: kept }
}

export const relsXml = (rels: string[]) =>
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n' +
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>`

export const put = (opened: OpenedPptx, path: string, xml: string) =>
  opened.archive.entries.set(path, new TextEncoder().encode(xml))

/** the theme's heading and body fonts in its latin, ea and cs slots */
function themeFonts(opened: OpenedPptx, theme: DocTheme): void {
  const path = 'ppt/theme/theme1.xml'
  const xml = opened.archive.readText(path)
  if (!xml) return
  const slots = (family: string) => {
    const f = escapeXmlAttr(family)
    return `<a:latin typeface="${f}"/><a:ea typeface="${f}"/><a:cs typeface="${f}"/>`
  }
  put(
    opened,
    path,
    xml
      .replace(
        /<a:majorFont>[\s\S]*?<\/a:majorFont>/,
        () => `<a:majorFont>${slots(theme.fonts.major)}</a:majorFont>`,
      )
      .replace(
        /<a:minorFont>[\s\S]*?<\/a:minorFont>/,
        () => `<a:minorFont>${slots(theme.fonts.minor)}</a:minorFont>`,
      ),
  )
}

/** the master's text styles: its title's and its body's */
function masterRoles(master: MasterPage | undefined) {
  const role = (r: PlaceholderRole) =>
    master?.page.elements.find((el): el is TextElement => isPlaceholder(el) && el.placeholder === r)
  const mt = role('title')
  return { mt, mb: role('body') ?? mt }
}

/** what a layout's placeholder says beyond the master's style for its role (no master: all) */
export function layoutStyle(
  master: MasterPage | undefined,
  theme: DocTheme,
): (el: TextElement) => string {
  const { mt, mb } = masterRoles(master)
  return (el) => {
    const from = el.placeholder === 'title' ? mt : mb
    const ref = el.placeholder === 'title' ? 'mj' : 'mn'
    const font =
      from && from.fontFamily === el.fontFamily
        ? undefined
        : fontXml(el.fontFamily, ref === 'mj' ? theme.fonts.major : theme.fonts.minor, ref)
    const color = !from || hexColor(from.color) !== hexColor(el.color)
    return `<a:lstStyle>${levelXml(1, el, { color, font }, false)}</a:lstStyle>`
  }
}

/**
 * The deck's first master with every layout: one of another master draws that one's shapes
 * itself, and shows its background (its page has it), so its slides look the same.
 */
function onFirstMaster(masters: MasterPage[]): MasterPage[] {
  const first = masterOf(masters)
  return masters.flatMap((m) => {
    if (m === first || (m.kind === 'layout' && masterOf(masters, m) === first)) return [m]
    if (m.kind === 'master') return []
    const elements = [...(m.hidesMaster ? [] : graphics(masterOf(masters, m))), ...m.page.elements]
    return [{ ...m, hidesMaster: true, page: { ...m.page, elements } }]
  })
}

/**
 * A package whose master and layouts are the deck's master pages (one blank slide left, on
 * the first layout, for the deck's first page) and where each layout id was written.
 */
export async function masterPackage(
  doc: ArtboardDocument,
  masters: MasterPage[],
  theme: DocTheme,
  load: LoadImage,
  notice: ExportNotice[],
): Promise<{ bytes: Uint8Array; layouts: Map<string, LayoutPart> }> {
  masters = onFirstMaster(masters)
  const master = masters.find((m) => m.kind === 'master')!
  const layoutPages = masters.filter((m) => m.kind === 'layout')
  const parts = [master, ...layoutPages]

  // the scratch deck: slide 0 stays blank (the deck's first slide), the master on slide 1,
  // each layout on the next
  const opened = await openPptx(await createBlankPptx())
  setSlideSize(opened, emu(doc.width), emu(doc.height))
  for (let i = 0; i < parts.length; i++) insertBlankSlide(opened, i)
  for (const [i, mp] of parts.entries()) {
    const slide = opened.deck.slides[i + 1]!
    background(opened, slide, mp.page.background)
    if (mp.page.backgroundImage) await backgroundImage(opened, slide, mp.page.backgroundImage, load)
    // a picture that cannot be written is the first slide's on that layout to report
    const first = Math.max(
      0,
      doc.pages.findIndex((p) => mp.kind === 'master' || p.layout === mp.layout),
    )
    const own: ExportNotice[] = []
    await writeElements(opened, i + 1, graphics(mp), load, own)
    notice.push(...own.map((n) => ({ ...n, page: first })))
  }
  const written = await openPptx(await savePptx(opened))

  const { mt, mb } = masterRoles(master)
  const style = (el: TextElement | undefined, ref: 'mj' | 'mn', levels: number) => {
    if (!el) return ''
    const font = fontXml(el.fontFamily, ref === 'mj' ? theme.fonts.major : theme.fonts.minor, ref)
    return Array.from({ length: levels }, (_, k) =>
      levelXml(k + 1, el, { color: true, font }, true),
    ).join('')
  }
  const txStyles =
    `<p:txStyles><p:titleStyle>${style(mt, 'mj', 1)}</p:titleStyle>` +
    `<p:bodyStyle>${style(mb, 'mn', 9)}</p:bodyStyle><p:otherStyle/></p:txStyles>`
  const lstStyle = layoutStyle(master, theme)

  const layouts = new Map<string, LayoutPart>()
  const ids: string[] = []
  const layoutRels: string[] = []
  const types: string[] = []
  for (const [k, mp] of layoutPages.entries()) {
    const s = scratch(written, k + 2)
    const path = `ppt/slideLayouts/slideLayout${k + 1}.xml`
    let spid = s.next
    const phs = mp.page.elements
      .filter(isPlaceholder)
      .map((el) => placeholderXml(el, spid++, lstStyle(el)))
      .join('')
    const hides = mp.hidesMaster ? ' showMasterSp="0"' : ''
    put(
      written,
      path,
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n' +
        `<p:sldLayout ${NS}${s.ns} preserve="1"${hides}>` +
        `<p:cSld name="${escapeXmlAttr(mp.name)}">${s.bg}${s.tree.replace('</p:spTree>', () => `${phs}</p:spTree>`)}</p:cSld>` +
        '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>',
    )
    put(
      written,
      path.replace(/([^/]+)$/, '_rels/$1.rels'),
      relsXml([
        ...s.rels,
        `<Relationship Id="rIdGladMaster" Type="${REL}/slideMaster" Target="../slideMasters/slideMaster1.xml"/>`,
      ]),
    )
    ids.push(`<p:sldLayoutId id="${2147483649 + k}" r:id="rIdGladLayout${k + 1}"/>`)
    layoutRels.push(
      `<Relationship Id="rIdGladLayout${k + 1}" Type="${REL}/slideLayout" Target="../slideLayouts/slideLayout${k + 1}.xml"/>`,
    )
    if (k > 0) types.push(`<Override PartName="/${path}" ContentType="${LAYOUT_TYPE}"/>`)
    layouts.set(mp.layout ?? mp.id, {
      path,
      boxes: new Map(mp.page.elements.filter(isPlaceholder).map((el) => [el.placeholder!, el])),
      drawn: drawnKey(layoutGraphics(masters, mp)),
    })
  }

  const s = scratch(written, 1)
  let spid = s.next
  const phs = master.page.elements
    .filter(isPlaceholder)
    .map((el) => placeholderXml(el, spid++, '<a:lstStyle/>'))
    .join('')
  put(
    written,
    'ppt/slideMasters/slideMaster1.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n' +
      `<p:sldMaster ${NS}${s.ns}>` +
      `<p:cSld>${s.bg}${s.tree.replace('</p:spTree>', () => `${phs}</p:spTree>`)}</p:cSld>` +
      '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>' +
      `<p:sldLayoutIdLst>${ids.join('')}</p:sldLayoutIdLst>${txStyles}</p:sldMaster>`,
  )
  put(
    written,
    'ppt/slideMasters/_rels/slideMaster1.xml.rels',
    relsXml([
      ...s.rels,
      ...layoutRels,
      `<Relationship Id="rIdGladTheme" Type="${REL}/theme" Target="../theme/theme1.xml"/>`,
    ]),
  )
  const ct = written.archive.readText('[Content_Types].xml') ?? ''
  put(written, '[Content_Types].xml', ct.replace('</Types>', `${types.join('')}</Types>`))
  writeTheme(written, theme)
  themeFonts(written, theme)

  // the scratch slides go; the blank first stays, on the first layout, for the caller
  for (let i = written.deck.slides.length - 1; i > 0; i--) deleteSlide(written, i)
  return { bytes: await savePptx(written), layouts }
}

/** the placeholder slots of a page's text boxes on its layout, with what they inherit */
export function slotsFor(
  elements: CanvasElement[],
  part: LayoutPart,
): Map<string, PlaceholderSlot> {
  const slots = new Map<string, PlaceholderSlot>()
  const taken = new Set<PlaceholderRole>()
  for (const el of elements) {
    if (!isPlaceholder(el) || taken.has(el.placeholder!)) continue
    const box = part.boxes.get(el.placeholder!)
    if (!box) continue
    taken.add(el.placeholder!)
    slots.set(el.id, {
      ...SLOTS[el.placeholder!],
      inherits: { font: box.fontFamily, color: hexColor(box.color)?.slice(0, 7) },
    })
  }
  return slots
}
