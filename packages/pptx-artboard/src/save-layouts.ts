// SPDX-License-Identifier: Apache-2.0
// Saving onto the original: the layouts the agent added or deleted (addLayout, removeLayout)
// as parts of the package, each listed in its master (docs/spec/pptx-mapping.md, Saving onto
// the original).
import {
  deriveTheme,
  graphics,
  type ArtboardDocument,
  type MasterPage,
  type TextElement,
} from '@gladoffice/artboard/model'
import {
  deleteSlide,
  escapeXmlAttr,
  insertBlankSlide,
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
import type { PptxBase } from './save-slides'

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
    const path = await writeLayout(opened, doc, mp, masterPart, style, load, notice, added)
    parts.set(mp.layout, path)
  }
  return { parts, added }
}

async function writeLayout(
  opened: OpenedPptx,
  doc: ArtboardDocument,
  mp: MasterPage,
  masterPart: string,
  style: (el: TextElement) => string,
  load: LoadImage,
  notice: ExportNotice[],
  added: MasterSource,
): Promise<string> {
  // its shapes are written on a scratch slide, whose shape tree and relationships it takes
  insertBlankSlide(opened, 0)
  const slide = opened.deck.slides[1]!
  if (mp.ownBackground) {
    background(opened, slide, mp.page.background)
    if (mp.page.backgroundImage) await backgroundImage(opened, slide, mp.page.backgroundImage, load)
  }
  const first = Math.max(
    0,
    doc.pages.findIndex((p) => p.layout === mp.layout),
  )
  const own: ExportNotice[] = []
  const written = await writeElements(opened, 1, graphics(mp), load, own)
  notice.push(...own.map((n) => ({ ...n, page: first })))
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
  const path = nextLayoutPath(opened)
  const name = path.slice(path.lastIndexOf('/') + 1)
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
  put(
    opened,
    relsOf(path),
    relsXml([
      ...s.rels,
      `<Relationship Id="rIdGladMaster" Type="${REL}/slideMaster" Target="../slideMasters/${masterPart.slice(masterPart.lastIndexOf('/') + 1)}"/>`,
    ]),
  )
  // the scratch slide goes; the pictures it wrote stay, the layout's relationships hold them
  deleteSlide(opened, 1)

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
  added[mp.id] = { part: path, elements }
  return path
}

/** the layout parts of the file whose layout the deck deleted: no new slide goes on one */
export function deletedLayouts(doc: ArtboardDocument, base: PptxBase): Set<string> {
  const kept = new Set((doc.masters ?? []).map((m) => m.id))
  return new Set(
    (base.snapshot.masters ?? []).flatMap((mp) => {
      const part = base.source.masters?.[mp.id]?.part
      return mp.kind === 'layout' && !kept.has(mp.id) && part ? [part] : []
    }),
  )
}

/**
 * Each deleted layout's part (deletedLayouts): dropped from its master's list and
 * relationships, then removed with what only it used. A part a slide still uses stays.
 */
export function removeDeletedLayouts(opened: OpenedPptx, gone: Set<string>): void {
  const used = new Set(opened.deck.slides.map((s) => s.layoutPath))
  for (const part of gone) {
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
    removePartWithOwnedResources(opened.archive, part)
  }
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
