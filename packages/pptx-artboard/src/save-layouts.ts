// SPDX-License-Identifier: Apache-2.0
// Saving onto the original: the layouts the agent added or deleted (addLayout, removeLayout)
// as parts of the package, each listed in its master (docs/spec/pptx-mapping.md, Saving onto
// the original).
import {
  deriveTheme,
  graphics,
  type ArtboardDocument,
  type CanvasElement,
  type MasterPage,
  type TextElement,
} from '@gladoffice/artboard/model'
import {
  collectSlideBundle,
  deleteElement,
  deleteSlide,
  elementSpid,
  escapeXmlAttr,
  insertBlankSlide,
  materializeSlideBundle,
  parseMasterPart,
  patchedElementXml,
  patchSlideXml,
  removePartWithOwnedResources,
  type OpenedPptx,
} from '@gladoffice/pptx-engine'
import {
  background,
  backgroundImage,
  writeElements,
  type ExportNotice,
  type LoadImage,
} from './export'
import {
  LAYOUT_TYPE,
  NS,
  REL,
  isPlaceholder,
  layoutStyle,
  placeholderXml,
  put,
  relsXml,
  scratch,
} from './masters-export'
import { toBase64 } from '@gladoffice/platform/base64'
import type { RemovedLayout } from './import-context'
import { moveFrame, placementOf, same, unframed } from './save-elements'
import { named, placeAbove, type PptxBase } from './save-slides'

type MasterSource = NonNullable<PptxBase['source']['masters']>

const relsOf = (path: string) => path.replace(/([^/]+)$/, '_rels/$1.rels')
const resolve = (from: string, target: string) =>
  new URL(target, `http://package/${from}`).pathname.slice(1)

function nextLayoutPath(opened: OpenedPptx): string {
  let max = 0
  for (const path of opened.archive.entries.keys()) {
    const m = /^ppt\/slideLayouts\/slideLayout(\d+)\.xml$/.exec(path)
    if (m) max = Math.max(max, Number(m[1]))
  }
  return `ppt/slideLayouts/slideLayout${max + 1}.xml`
}

/** a free id for a `p:sldLayoutId`: master and layout ids share one range from 2^31 (ECMA-376) */
function nextLayoutId(opened: OpenedPptx): number {
  let max = 2147483648
  for (const path of opened.archive.entries.keys()) {
    if (path !== 'ppt/presentation.xml' && !/^ppt\/slideMasters\/[^/]+\.xml$/.test(path)) continue
    const xml = opened.archive.readText(path) ?? ''
    for (const m of xml.matchAll(/<p:sld(?:Master|Layout)Id\b[^>]*?\bid=["'](\d+)["']/g))
      max = Math.max(max, Number(m[1]))
  }
  return max + 1
}

/**
 * The part each layout id of `deck` stands for, by its own layout pages (the source map keys
 * parts by page id): the deck as saved and the deck now may give one `custom-<n>` id to two
 * layouts, one removed and one added since
 */
export function knownParts(deck: ArtboardDocument, base: PptxBase): Map<string, string> {
  const parts = new Map<string, string>()
  for (const mp of deck.masters ?? []) {
    const part = base.source.masters?.[mp.id]?.part
    if (mp.kind === 'layout' && mp.layout && part && part !== mp.layout) parts.set(mp.layout, part)
  }
  return parts
}

/**
 * Each layout the deck added since its file was saved, written as a new part of the package
 * and listed in its master; returns the part each layout id is saved as where the id is not
 * that part's path (a `custom-<n>` layout, this save's or an earlier one's), and the source
 * map entries of the new parts.
 */
export async function writeAddedLayouts(
  opened: OpenedPptx,
  doc: ArtboardDocument,
  base: PptxBase,
  load: LoadImage,
  notice: ExportNotice[],
): Promise<{ parts: Map<string, string>; added: MasterSource }> {
  const parts = knownParts(doc, base)
  const added: MasterSource = {}
  const known = base.source.masters
  const master = doc.masters?.find((m) => m.kind === 'master')
  const masterPart = master && known?.[master.id]?.part
  if (!known || !masterPart) return { parts, added }
  // every font and colour said, not only those that differ from the master: a save keeps the
  // master part's text styles as the file has them, whatever the deck's master now says
  const style = layoutStyle(undefined, deriveTheme(doc))
  for (const mp of doc.masters!) {
    if (mp.kind !== 'layout' || !mp.layout) continue
    if (known[mp.id]) continue
    const first = Math.max(
      0,
      doc.pages.findIndex((p) => p.layout === mp.layout),
    )
    const own: ExportNotice[] = []
    const path = nextLayoutPath(opened)
    const origin = originOf(opened, doc, mp, masterPart, path, base, added)
    const elements = origin
      ? await writeFrom(opened, mp, path, origin, style, load, own)
      : await writeAfresh(opened, mp, path, masterPart, style, load, own)
    notice.push(...own.map((n) => ({ ...n, page: first })))
    register(opened, path, masterPart)
    added[mp.id] = { part: path, elements }
    parts.set(mp.layout, path)
  }
  return { parts, added }
}

const masterRel = (masterPart: string) =>
  `<Relationship Id="rIdGladMaster" Type="${REL}/slideMaster" Target="../slideMasters/${masterPart.slice(masterPart.lastIndexOf('/') + 1)}"/>`

/** a layout part a new one goes on from, which keeps what the deck does not hold (its date,
 * footer and slide number boxes, a content placeholder's kind) */
interface Origin {
  xml: string
  rels: string
  /** the layout as that part has it, with the ids of the new one's elements */
  was: MasterPage
  elements: Record<string, number[]>
}

/**
 * The part `mp` starts from: its own, which an earlier save took out (back by an undo), else
 * that of the layout it was copied from (`copyOf`), in the file or taken out of it
 */
function originOf(
  opened: OpenedPptx,
  doc: ArtboardDocument,
  mp: MasterPage,
  masterPart: string,
  path: string,
  base: PptxBase,
  added: MasterSource,
): Origin | undefined {
  const { removed, masters } = base.source
  const { id, elements: ids } = removed?.[mp.id] ? { id: mp.id, elements: {} } : (mp.copyOf ?? {})
  if (!id) return undefined
  const kept = removed?.[id]
  const from = kept ?? masters?.[id] ?? added[id]
  const was = kept?.layout ?? (added[id] ? doc : base.snapshot).masters?.find((m) => m.id === id)
  if (!from || !was) return undefined
  const copies = new Map(Object.entries(ids ?? {}))
  const idOf = (v: string) => copies.get(v) ?? v
  const origin = {
    was: JSON.parse(JSON.stringify(was), (_key, v) =>
      typeof v === 'string' ? idOf(v) : v,
    ) as MasterPage,
    elements: Object.fromEntries(Object.entries(from.elements).map(([e, v]) => [idOf(e), v])),
  }
  if ('part' in from) {
    const xml = opened.archive.readText(from.part)
    return xml
      ? { ...origin, xml, rels: opened.archive.readText(relsOf(from.part)) ?? relsXml([]) }
      : undefined
  }
  // what the file still has is used from there
  const parts = Object.fromEntries(
    Object.entries(from.bundle.parts).filter(([part, base64]) => {
      const now = opened.archive.readBytes(part)
      return !now || toBase64(now) !== base64
    }),
  )
  const rels = materializeSlideBundle(opened.archive, { ...from.bundle, parts }, path, '')
  return {
    ...origin,
    xml: from.bundle.slideXml,
    rels: rels.replace('</Relationships>', () => `${masterRel(masterPart)}</Relationships>`),
  }
}

/** a date, footer or slide number box: only a part that has it keeps it, as the file has it */
const isBox = (el: CanvasElement) => el.type === 'text' && !!(el.field || el.footer)
const lostBox = (el: CanvasElement): ExportNotice => ({
  page: 0,
  kind: 'text',
  element: el.name ?? el.id,
})

/** the layout as a copy of the part it goes on from, with what the deck changed; returns the
 * shape ids of its elements */
async function writeFrom(
  opened: OpenedPptx,
  mp: MasterPage,
  path: string,
  { xml, rels, was, elements: from }: Origin,
  style: (el: TextElement) => string,
  load: LoadImage,
  notice: ExportNotice[],
): Promise<Record<string, number[]>> {
  let start = named(xml, mp.name)
  if (!mp.hidesMaster !== !was.hidesMaster)
    start = start.replace(/<p:sldLayout\b[^>]*>/, (tag) => {
      const shown = tag.replace(/\sshowMasterSp=(?:"[^"]*"|'[^']*')/, '')
      return mp.hidesMaster ? shown.replace(/>$/, ' showMasterSp="0">') : shown
    })
  if (!mp.ownBackground) start = start.replace(/<p:bg>[\s\S]*?<\/p:bg>/, '')
  put(opened, path, start)
  put(opened, relsOf(path), rels)
  const part = parseMasterPart(opened.archive, path)!
  // the slide writers write onto a slide of the deck: the layout stands there meanwhile
  const at = opened.deck.slides.push(part) - 1
  const elements: Record<string, number[]> = {}
  const before = new Map(was.page.elements.map((e) => [e.id, e]))
  const fresh: TextElement[] = []
  const liveOf = (id: string) => part.elements.find((e) => from[id]?.includes(elementSpid(e) ?? -1))
  let below: number | null = null
  const place = (spids: number[], move: boolean) => {
    for (const spid of spids) {
      if (move) placeAbove(opened, at, spid, below)
      below = spid
    }
  }
  const now = new Set(mp.page.elements.map((e) => e.id))
  const moved = !same(
    was.page.elements.flatMap((e) => (now.has(e.id) ? [e.id] : [])),
    mp.page.elements.flatMap((e) => (before.has(e.id) ? [e.id] : [])),
  )
  for (const el of mp.page.elements) {
    const old = before.get(el.id)
    const live = old && liveOf(el.id)
    const kept = old && same(unframed(el), unframed(old))
    if (isBox(el) && !(kept && live)) notice.push(lostBox(el))
    if (old && (kept || isBox(el))) {
      if (live && !same(placementOf(el), placementOf(old))) moveFrame(live, el, old)
      place((elements[el.id] = from[el.id] ?? []), moved)
      continue
    }
    if (isPlaceholder(el)) {
      if (!live) {
        fresh.push(el)
        continue
      }
      // the slides on the layout name its placeholder by type and index: they stay
      const ph = /<p:ph\b[^>]*?(?:\/>|>[\s\S]*?<\/p:ph>)/.exec(patchedElementXml(live))
      const spid = elementSpid(live)!
      live.anchor.originalXml = placeholderXml(el, spid, style(el)).replace(
        /<p:ph\b[^>]*\/>/,
        (own) => ph?.[0] ?? own,
      )
      part.structureDirty = true
      place((elements[el.id] = [spid]), moved)
      continue
    }
    if (live) deleteElement(opened, part, live.id)
    if (!graphics(mp).includes(el)) continue
    const written = await writeElements(opened, at, [el], load, notice)
    place((elements[el.id] = written.map((w) => w.spid)), true)
  }
  for (const old of was.page.elements) {
    const live = !now.has(old.id) && liveOf(old.id)
    if (live) deleteElement(opened, part, live.id)
  }
  const { background: fill, backgroundImage: picture } = mp.page
  if (
    mp.ownBackground &&
    !(was.ownBackground && same([fill, picture], [was.page.background, was.page.backgroundImage]))
  ) {
    background(opened, part, fill)
    if (picture) await backgroundImage(opened, part, picture, load)
  }
  opened.deck.slides.splice(at, 1)
  const done = patchSlideXml(part)
  let spid = Math.max(1, ...[...done.matchAll(/<p:cNvPr\b[^>]*?\sid="(\d+)"/g)].map((m) => +m[1]!))
  const phs = fresh.map((el) => {
    elements[el.id] = [++spid]
    return placeholderXml(el, spid, style(el))
  })
  put(
    opened,
    path,
    // the shape tree's own extension list stays its last child
    done.replace(
      /(?:<p:extLst>(?:(?!<\/p:extLst>)[\s\S])*<\/p:extLst>\s*)?<\/p:spTree>/,
      (end) => phs.join('') + end,
    ),
  )
  return elements
}

/** the layout as a new part, from the deck alone; returns the shape ids of its elements */
async function writeAfresh(
  opened: OpenedPptx,
  mp: MasterPage,
  path: string,
  masterPart: string,
  style: (el: TextElement) => string,
  load: LoadImage,
  notice: ExportNotice[],
): Promise<Record<string, number[]>> {
  // its shapes are written on a scratch slide, whose shape tree and relationships it takes
  insertBlankSlide(opened, 0)
  const slide = opened.deck.slides[1]!
  if (mp.ownBackground) {
    background(opened, slide, mp.page.background)
    if (mp.page.backgroundImage) await backgroundImage(opened, slide, mp.page.backgroundImage, load)
  }
  const written = await writeElements(opened, 1, graphics(mp), load, notice)
  notice.push(...mp.page.elements.filter(isBox).map(lostBox))
  // the writers change the slide's model; its part is written when the package is saved
  put(opened, slide.path, patchSlideXml(slide))
  const s = scratch(opened, 1)
  const elements: Record<string, number[]> = {}
  for (const w of written) (elements[w.top] ??= []).push(w.spid)
  let spid = s.next
  const phs = mp.page.elements
    .filter(isPlaceholder)
    .map((el) => {
      elements[el.id] = [spid]
      return placeholderXml(el, spid++, style(el))
    })
    .join('')
  const hides = mp.hidesMaster ? ' showMasterSp="0"' : ''
  put(
    opened,
    path,
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n' +
      `<p:sldLayout ${NS}${s.ns} preserve="1"${hides}>` +
      // a function, so a placeholder prompt with `$&` stays literal
      `<p:cSld name="${escapeXmlAttr(mp.name)}">${s.bg}${s.tree.replace('</p:spTree>', () => `${phs}</p:spTree>`)}</p:cSld>` +
      '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>',
  )
  put(opened, relsOf(path), relsXml([...s.rels, masterRel(masterPart)]))
  // the scratch slide goes; the pictures it wrote stay, the layout's relationships hold them
  deleteSlide(opened, 1)
  return elements
}

/** lists the layout part in its master and the content types */
function register(opened: OpenedPptx, path: string, masterPart: string): void {
  const name = path.slice(path.lastIndexOf('/') + 1)
  const rels = opened.archive.readText(relsOf(masterPart)) ?? relsXml([])
  let n = 1
  while (new RegExp(`Id=["']rIdGladLayout${n}["']`).test(rels)) n++
  const rid = `rIdGladLayout${n}`
  put(
    opened,
    relsOf(masterPart),
    rels.replace(
      '</Relationships>',
      () =>
        `<Relationship Id="${rid}" Type="${REL}/slideLayout" Target="../slideLayouts/${name}"/></Relationships>`,
    ),
  )
  const entry = `<p:sldLayoutId id="${nextLayoutId(opened)}" r:id="${rid}"/>`
  const xml = opened.archive.readText(masterPart) ?? ''
  put(
    opened,
    masterPart,
    /<\/p:sldLayoutIdLst>/.test(xml)
      ? xml.replace('</p:sldLayoutIdLst>', () => `${entry}</p:sldLayoutIdLst>`)
      : xml.replace(
          /<p:clrMap\b[^>]*\/>/,
          (map) => `${map}<p:sldLayoutIdLst>${entry}</p:sldLayoutIdLst>`,
        ),
  )
  const types = opened.archive.readText('[Content_Types].xml') ?? ''
  put(
    opened,
    '[Content_Types].xml',
    types.replace(
      '</Types>',
      () => `<Override PartName="/${path}" ContentType="${LAYOUT_TYPE}"/></Types>`,
    ),
  )
}

/** the layout parts of the file whose layout the deck deleted, and that layout: no new slide
 * goes on one */
export function deletedLayouts(doc: ArtboardDocument, base: PptxBase): Map<string, MasterPage> {
  const kept = new Set((doc.masters ?? []).map((m) => m.id))
  return new Map(
    (base.snapshot.masters ?? []).flatMap((mp): [string, MasterPage][] => {
      const part = base.source.masters?.[mp.id]?.part
      return mp.kind === 'layout' && !kept.has(mp.id) && part ? [[part, mp]] : []
    }),
  )
}

/**
 * Each deleted layout's part (deletedLayouts): dropped from its master's list and
 * relationships, then removed with what only it used. A part a slide still uses stays.
 * Returns what was taken out, by page id, for an undo after the save.
 */
export function removeDeletedLayouts(
  opened: OpenedPptx,
  gone: Map<string, MasterPage>,
  base: PptxBase,
): Record<string, RemovedLayout> {
  const removed: Record<string, RemovedLayout> = {}
  const used = new Set(opened.deck.slides.map((s) => s.layoutPath))
  for (const [part, layout] of gone) {
    if (used.has(part)) continue
    const master = [...opened.archive.entries.keys()].find(
      (p) =>
        /^ppt\/slideMasters\/[^/]+\.xml$/.test(p) &&
        [...opened.archive.readRels(p).values()].some((r) => resolve(p, r.target) === part),
    )
    if (master) {
      const rel = [...opened.archive.readRels(master).values()].find(
        (r) => resolve(master, r.target) === part,
      )!
      const xml = opened.archive.readText(master) ?? ''
      put(
        opened,
        master,
        xml.replace(new RegExp(`<p:sldLayoutId\\b[^>]*\\br:id=["']${rel.id}["'][^>]*/>`), ''),
      )
      const rels = opened.archive.readText(relsOf(master)) ?? ''
      put(
        opened,
        relsOf(master),
        rels.replace(new RegExp(`<Relationship\\b[^>]*\\bId=["']${rel.id}["'][^>]*/>`), ''),
      )
    }
    // its master and that one's layouts are not among the parts it is kept with
    const own = opened.archive.readText(relsOf(part)) ?? relsXml([])
    const xml = opened.archive.readText(part)!
    put(opened, relsOf(part), own.replace(/<Relationship\b[^>]*\/slideMaster["'][^>]*>/, ''))
    removed[layout.id] = {
      layout,
      elements: base.source.masters![layout.id]!.elements,
      bundle: collectSlideBundle(opened.archive, part, xml),
    }
    removePartWithOwnedResources(opened.archive, part)
  }
  return removed
}

/** the deck with its layout ids as the parts they are saved as (writeAddedLayouts) */
export function onParts(doc: ArtboardDocument, parts: Map<string, string>): ArtboardDocument {
  if (!parts.size) return doc
  const to = (layout: string | undefined) => (layout && parts.get(layout)) ?? layout
  return {
    ...doc,
    pages: doc.pages.map((p) =>
      p.layout && parts.has(p.layout) ? { ...p, layout: to(p.layout) } : p,
    ),
    ...(doc.masters
      ? {
          masters: doc.masters.map((m) =>
            m.layout && parts.has(m.layout) ? { ...m, layout: to(m.layout) } : m,
          ),
        }
      : {}),
  }
}
