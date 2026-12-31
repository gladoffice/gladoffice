// SPDX-License-Identifier: Apache-2.0
// Shapes of one slide that share an id (docs/spec/pptx-mapping.md, Saving onto the original).
import {
  elementSpid,
  materializeSlide,
  parseMasterPart,
  patchSlideXml,
  type OpenedPptx,
  type Slide,
} from '@gladoffice/pptx-engine'

/** A shape's id, past the quoted attributes before it (ink's `p14:cNvPr` too), and the ends of
 * a markup-compatibility block. An OLE object's preview is no shape of the slide. */
const TOKENS =
  /<!--[\s\S]*?-->|<p:oleObj\b[^>]*\/>|<p:oleObj\b[\s\S]*?<\/p:oleObj>|<(\/?)mc:AlternateContent\b[^>]*>|(<(?:p|p14):cNvPr(?:\s+[\w:]+\s*=\s*(?:"[^"]*"|'[^']*'))*?\s+id\s*=\s*["'])(\d+)/g
/** and the shape of a damaged deck that has no `p:cNvPr`, by the start of what should hold it */
const LABELS = new RegExp(
  TOKENS.source +
    String.raw`|<p:nv(?:Sp|Pic|GraphicFrame|CxnSp|GrpSp)Pr\s*>(?!(?:\s|<!--[\s\S]*?-->)*<p:cNvPr\b)`,
  'g',
)
/** the largest shape id PowerPoint opens without a repair */
const MAX_ID = 0x7fffffff

/** The shape `xml` for `slide`, with other ids when a shape there has one of its own; the
 * connectors in it stay on its shapes. `now`: the new ids by the old. */
export function renumbered(slide: Slide, xml: string): { xml: string; now: Map<number, number> } {
  const idsOf = (text: string) => [...text.matchAll(TOKENS)].flatMap((m) => (m[3] ? [+m[3]] : []))
  const taken = new Set(slide.elements.flatMap((e) => idsOf(e.anchor.originalXml)))
  const own = idsOf(xml)
  if (!own.some((id) => taken.has(id))) return { xml, now: new Map() }
  let last = Math.max(1, ...taken, ...own)
  const now = new Map([...new Set(own)].map((id) => [id, ++last]))
  const text = xml
    .replace(TOKENS, (token, _close, head?: string, id?: string) =>
      head ? head + now.get(Number(id)) : token,
    )
    .replace(
      /(<a:(?:st|end)Cxn\b[^>]*?\bid=["'])(\d+)/g,
      (_, head: string, id: string) => head + (now.get(Number(id)) ?? id),
    )
  return { xml: text, now }
}

/**
 * Gives every shape of `slide` whose id an earlier one has an id of its own, in document order:
 * import and save find a shape by its id, and so agree on which it is. The first keeps the id,
 * which animations, connectors and comments name; a shape without a `p:cNvPr` gets one. True when
 * an id changed.
 */
function separateIds(slide: Slide): boolean {
  const seen = new Set<number>()
  let taken: Set<number> | undefined
  let last = 0
  const free = () => {
    if (!taken) {
      const named = slide.originalXml.matchAll(/\b(?:id|spid)\s*=\s*["'](\d+)["']/g)
      taken = new Set([...named].map((m) => Number(m[1])).filter((id) => id <= MAX_ID))
      for (const id of taken) last = Math.max(last, id)
    }
    do last = last >= MAX_ID ? 2 : last + 1
    while (taken.has(last))
    taken.add(last)
    return last
  }
  let changed = false
  for (const { anchor } of slide.elements) {
    // a markup-compatibility block is one shape, written once for each kind of reader
    let depth = 0
    const inBlock = new Map<number, number>()
    anchor.originalXml = anchor.originalXml.replace(
      LABELS,
      (token, close?: string, head?: string, digits?: string) => {
        if (token.startsWith('<p:nv')) {
          changed = true
          return `${token}<p:cNvPr id="${free()}" name=""/>`
        }
        if (close !== undefined) {
          depth += close ? -1 : 1
          if (!depth) inBlock.clear()
        }
        if (head === undefined) return token
        const id = Number(digits)
        const own = inBlock.get(id) ?? (seen.has(id) ? free() : id)
        seen.add(own)
        if (depth) inBlock.set(id, own)
        if (own === id) return token
        changed = true
        return head + own
      },
    )
  }
  return changed
}

const CREATIONS = new RegExp(
  TOKENS.source + String.raw`|(<a16:creationId\b[^>]*?\sid\s*=\s*["']\{?)([\da-fA-F-]{36})`,
  'g',
)

export function separateCreationIds(slide: Slide): void {
  const seen = new Set<string>()
  // Choice and Fallback name the same shape by the same numeric id.
  const byShape = new Map<string, string>()
  for (const { anchor } of slide.elements) {
    let shape: string
    anchor.originalXml = anchor.originalXml.replace(
      CREATIONS,
      (token, _close, _head, digits, prefix, guid) => {
        if (digits) shape = digits
        if (!guid) return token
        const id = guid.toUpperCase()
        const key = shape + id
        const own = byShape.get(key) ?? (seen.has(id) ? crypto.randomUUID().toUpperCase() : id)
        byShape.set(key, own)
        seen.add(own)
        if (own === id) return token
        slide.structureDirty = true
        return prefix + own
      },
    )
  }
}

/** Slide `index`, each of its shapes with an id of its own. */
export function slideOfOwnIds(opened: OpenedPptx, index: number): Slide {
  const slide = opened.deck.slides[index]!
  return (separateIds(slide) && materializeSlide(opened, index)) || slide
}

/** The shapes `slideOfOwnIds` gives, while `slide` itself stays as it is. */
function separated(slide: Slide) {
  const elements = slide.elements.map((e) => ({ ...e, anchor: { ...e.anchor } }))
  separateIds({ ...slide, elements })
  return elements
}
export const ownIds = (slide: Slide): (number | null)[] => separated(slide).map(elementSpid)
export const ownIdsXml = (slide: Slide): string =>
  separated(slide)
    .map((e) => e.anchor.originalXml)
    .join('')

/** `parseMasterPart` of a master or layout, each of its shapes with an id of its own. */
export function masterOfOwnIds(archive: OpenedPptx['archive'], path: string): Slide | null {
  const part = parseMasterPart(archive, path)
  if (!part || !separateIds(part)) return part
  archive.entries.set(path, new TextEncoder().encode(patchSlideXml(part)))
  return parseMasterPart(archive, path)
}
