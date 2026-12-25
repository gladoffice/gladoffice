// SPDX-License-Identifier: Apache-2.0
import { Buffer } from 'buffer'
import { materializeSlide, parseSlideFromArchive, type OpenedPptx } from '../index'
import { removeRelationshipAndCollectOwnedTarget } from '../resource-cleanup'
import { relsPathFor, resolveTarget } from '../zip'

const PRESENTATION = 'ppt/presentation.xml'
const HAS_LINKS =
  /^ppt\/(?:(?:slides|notesSlides|slideLayouts|slideMasters|diagrams)\/[^/]+|viewProps)\.xml$/
const LINK =
  /<a:(hlink\w+)\b((?:"[^"]*"|'[^']*'|[^"'>])*?)(?:\/>|>(?:(?!<\/a:\1>)[\s\S])*<\/a:\1>)/g

/** What a slide is known by in the presentation part, read before the slide goes */
export function slideRef({ archive }: OpenedPptx, path: string) {
  const rid = [...archive.readRels(PRESENTATION).values()].find(
    (r) => resolveTarget(PRESENTATION, r.target) === path,
  )?.id
  const tag = new RegExp(`<p:sldId\\s[^>]*r:id="${rid}"[^>]*/>`).exec(
    archive.readText(PRESENTATION) ?? '',
  )?.[0]
  return { path, rid: rid ?? '', sldId: /\sid="(\d+)"/.exec(tag ?? '')?.[1] ?? '' }
}

/**
 * Remove a deleted slide's places in custom shows, sections and the outline view, and the links
 * to it from slides, notes, layouts, masters and SmartArt: a relationship to a part that is gone
 * makes PowerPoint repair the file. The text, shape or picture that was the link stays; a slide
 * zoom becomes its picture.
 */
export function removeLinksToSlide(
  opened: OpenedPptx,
  { path, rid, sldId }: ReturnType<typeof slideRef>,
): void {
  const { archive, deck } = opened
  const places = new RegExp(
    `<p:sld\\s[^>]*r:id="${rid}"[^>]*/>|<p14:sldId\\s[^>]*id="${sldId}"[^>]*/>`,
    'g',
  )
  const pres = archive.readText(PRESENTATION)!
  archive.entries.set(PRESENTATION, Buffer.from(pres.replace(places, ''), 'utf8'))

  const name = path.slice(path.lastIndexOf('/') + 1)
  const zoom = new RegExp(
    '<mc:AlternateContent\\b[^>]*>\\s*<mc:Choice\\b[^>]*>' +
      `(?:(?!</?mc:)[\\s\\S])*?<pslz:sldZmObj\\b[^>]*\\bsldId="${sldId}"(?:(?!</?mc:)[\\s\\S])*` +
      '</mc:Choice>\\s*<mc:Fallback\\b[^>]*>((?:(?!</?mc:)[\\s\\S])*)</mc:Fallback>\\s*</mc:AlternateContent>',
    'g',
  )
  for (const part of [...archive.entries.keys()]) {
    if (!HAS_LINKS.test(part) || !archive.readText(relsPathFor(part))?.includes(name)) continue
    const rels = new Set(
      [...archive.readRels(part).values()]
        .filter((r) => r.targetMode !== 'External' && resolveTarget(part, r.target) === path)
        .map((r) => r.id),
    )
    if (!rels.size) continue
    const index = deck.slides.findIndex((s) => s.path === part)
    if (index >= 0) materializeSlide(opened, index)
    const xml = archive
      .readText(part)!
      .replace(zoom, (_all, picture: string) => picture)
      .replace(LINK, (tag, _name, attrs: string) =>
        rels.has(/\sr:id="([^"]*)/.exec(attrs)?.[1] ?? '') ? '' : tag,
      )
      .replace(/<p:sld\s[^>]*?\br:id="([^"]*)"[^>]*\/>/g, (tag, id: string) =>
        rels.has(id) ? '' : tag,
      )
    archive.entries.set(part, Buffer.from(xml, 'utf8'))
    for (const id of rels) removeRelationshipAndCollectOwnedTarget(archive, part, id)
    const fresh = index >= 0 && parseSlideFromArchive(archive, part)
    if (fresh) deck.slides[index] = fresh
  }
}
