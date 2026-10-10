// SPDX-License-Identifier: Apache-2.0
// Custom slide shows in PowerPoint files (docs/spec/editors.md, Custom slide shows):
// presentation.xml `p:custShowLst`, whose `p:sld r:id` are the presentation's slide
// relationships.
import type { ArtboardDocument, CustomShow } from '@gladoffice/artboard/model'
import { uid } from '@gladoffice/artboard/model'
import type { OpenedPptx } from '@gladoffice/pptx-engine'

const PRES = 'ppt/presentation.xml'
const SLIDE_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide'

/** slide part path ↔ its relationship id in presentation.xml.rels */
function slideRels(opened: OpenedPptx): Map<string, string> {
  const out = new Map<string, string>()
  for (const rel of opened.archive.readRels(PRES).values())
    if (rel.type === SLIDE_REL) out.set(`ppt/${rel.target.replace(/^\/?ppt\//, '')}`, rel.id)
  return out
}

const unescape = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
const escape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** The deck's custom shows, their slides as page ids (`pageIds` in slide order). */
export function readCustomShows(opened: OpenedPptx, pageIds: string[]): CustomShow[] | undefined {
  const pres = opened.archive.readText(PRES) ?? ''
  const list = /<p:custShowLst>([\s\S]*?)<\/p:custShowLst>/.exec(pres)?.[1]
  if (!list) return undefined
  const byRel = new Map([...slideRels(opened)].map(([path, id]) => [id, path]))
  const index = new Map(opened.deck.slides.map((s, i) => [s.path, i]))
  const shows: CustomShow[] = []
  for (const m of list.matchAll(/<p:custShow\b([^>]*)>([\s\S]*?)<\/p:custShow>/g)) {
    const name = unescape(/\bname="([^"]*)"/.exec(m[1]!)?.[1] ?? '')
    const pages = [...m[2]!.matchAll(/<p:sld\b[^>]*\br:id="([^"]+)"/g)].flatMap((s) => {
      const i = index.get(byRel.get(s[1]!) ?? '')
      return i === undefined ? [] : [pageIds[i]!]
    })
    shows.push({ id: uid(), name, pages })
  }
  return shows.length ? shows : undefined
}

/** Write the document's custom shows as presentation.xml's `p:custShowLst` (none: removed). */
export function writeCustomShows(opened: OpenedPptx, doc: ArtboardDocument): void {
  const pres = opened.archive.readText(PRES)
  if (!pres) return
  const rels = slideRels(opened)
  const ridOf = new Map(
    doc.pages.map((p, i) => [p.id, rels.get(opened.deck.slides[i]?.path ?? '')]),
  )
  const shows = (doc.customShows ?? []).map(
    (show, n) =>
      `<p:custShow name="${escape(show.name)}" id="${n}"><p:sldLst>${show.pages
        .flatMap((id) => (ridOf.get(id) ? [`<p:sld r:id="${ridOf.get(id)}"/>`] : []))
        .join('')}</p:sldLst></p:custShow>`,
  )
  const list = shows.length ? `<p:custShowLst>${shows.join('')}</p:custShowLst>` : ''
  let next = pres.replace(/<p:custShowLst>[\s\S]*?<\/p:custShowLst>|<p:custShowLst\/>/, '')
  if (list) {
    // after notesSz and embeddedFontLst, before photoAlbum, custDataLst, kinsoku,
    // defaultTextStyle, modifyVerifier and extLst
    const after = /<\/p:embeddedFontLst>|<p:notesSz\b[^>]*\/>/g
    let at = -1
    for (const m of next.matchAll(after)) at = m.index! + m[0].length
    if (at < 0) {
      const before =
        /<p:(?:photoAlbum|custDataLst|kinsoku|defaultTextStyle|modifyVerifier|extLst)\b/.exec(next)
      at = before ? before.index : next.lastIndexOf('</p:presentation>')
    }
    next = next.slice(0, at) + list + next.slice(at)
  }
  if (next !== pres) opened.archive.entries.set(PRES, new TextEncoder().encode(next))
}
