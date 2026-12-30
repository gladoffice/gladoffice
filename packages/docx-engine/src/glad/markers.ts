// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The markers of ranges in a written body: one pair and one reference for each comment, bookmarks in
// pairs, none for a move that is settled (docs/spec/docs-source-roundtrip.md, Writer hygiene).

import { linkSourceName } from './bookmarks'
import { attrsOfTag } from './block-revision-xml'

// a reference is a run of its own: only its properties beside it, never past its run's end
const COMMENT_MARKER_RE =
  /<w:commentRange(Start|End)\b[^>]*?(?:\/>|>\s*<\/w:commentRange(?:Start|End)>)|<w:r\b[^>]*>\s*(?:<w:rPr\b[^>]*\/>|<w:rPr\b[^>]*>(?:(?!<\/w:r>)[\s\S])*?<\/w:rPr>)?\s*<w:comment(Reference)\b[^>]*\/>\s*<\/w:r>/g
const idOf = (xml: string) => /\bw:id=(["'])(.*?)\1/.exec(xml)?.[2] ?? ''
const commentKey = (m: RegExpMatchArray) => `${m[1] ?? m[2]}:${idOf(m[0])}`

/** a comment's first start and last end and reference: Enter inside its text writes its
 * markers in both halves */
function oneMarkerPerComment(xml: string): string {
  // a text box's VML fallback repeats its markers for readers that take that branch
  const fallbacks = [...xml.matchAll(/<mc:Fallback\b[\s\S]*?<\/mc:Fallback>/g)]
  const all = [...xml.matchAll(COMMENT_MARKER_RE)].filter(
    (m) => !fallbacks.some((f) => m.index > f.index && m.index < f.index + f[0].length),
  )
  // the first start, the last end and reference of each comment
  const kept = new Map<string, number>()
  all.forEach((m, i) => {
    if (!m[1]?.startsWith('Start') || !kept.has(commentKey(m))) kept.set(commentKey(m), i)
  })
  // a range missing one of its ends (paragraphs joined) goes; its reference stays
  const unpaired = (key: string) =>
    !key.startsWith('Reference') &&
    !kept.has(key.replace(/^(Start|End)/, (k) => (k === 'Start' ? 'End' : 'Start')))
  let out = ''
  let cursor = 0
  all.forEach((m, i) => {
    if (kept.get(commentKey(m)) === i && !unpaired(commentKey(m))) return
    out += xml.slice(cursor, m.index)
    cursor = m.index + m[0].length
  })
  return cursor ? out + xml.slice(cursor) : xml
}

const BOOKMARK_RE = /<w:bookmark(Start|End)\b[^>]*?(?:\/>|>\s*<\/w:bookmark(?:Start|End)>)/g

/** a bookmark that was one pair stays one: its first start and last end after it. Without an end it
 * ends where it starts; an end without its start goes */
export function pairedBookmarks(xml: string, original: string): string {
  const ids = new Map<string, string>()
  const originalOrder = new Map<string, string>()
  for (const [tag, side] of original.matchAll(BOOKMARK_RE)) {
    const id = idOf(tag)
    originalOrder.set(id, (originalOrder.get(id) ?? '') + side![0])
    if (side === 'Start') ids.set(attrsOfTag(tag)['w:name']!, id)
  }
  const pairs = new Map<string, { start?: number; end?: number; editedEnd?: number }>()
  const pieces = new Map<number, string>()
  const newEnds = new Map<string, number>()
  let paragraphEnd = -1
  for (const match of xml.matchAll(BOOKMARK_RE)) {
    const [tag, side] = match
    const at = match.index
    let id = idOf(tag)
    const generated = !id
    if (generated) {
      const name = attrsOfTag(tag)['w:name']!
      if (linkSourceName.test(name)) continue
      if (!ids.has(name)) {
        // pairRangeBookmarks assigns a fresh id to the first pair it sees.
        if (side === 'End') newEnds.set(name, at)
        continue
      }
      id = ids.get(name)!
      pieces.set(at, id)
    }
    if (originalOrder.get(id) !== 'SE') continue
    const pair = pairs.get(id) ?? {}
    pairs.set(id, pair)
    if (side === 'Start') pair.start ??= at
    else {
      // A numbered end on its own has no name for the paragraph merge. In the
      // same paragraph the editor's end supersedes it, even when it moved left.
      if (generated) {
        if (at > paragraphEnd) paragraphEnd = xml.indexOf('</w:p>', at)
        pair.editedEnd = paragraphEnd
      }
      if (generated || at > (pair.editedEnd ?? -1)) pair.end = at
    }
  }
  return xml.replace(BOOKMARK_RE, (tag: string, side: string, at: number) => {
    const id = pieces.get(at) ?? idOf(tag)
    if (
      !id &&
      side === 'End' &&
      newEnds.size &&
      (newEnds.get(attrsOfTag(tag)['w:name']!) ?? at) > at
    )
      return ''
    const pair = pairs.get(id)
    if (!pair) return tag
    const { start, end } = pair
    if (start === undefined) return ''
    const closed = end !== undefined && end > start
    const last = `<w:bookmarkEnd w:id="${id}"/>`
    if (side === 'End') return closed && at === end ? (pieces.has(at) ? last : tag) : ''
    if (at !== start) return ''
    const first = pieces.has(at) ? tag.replace('w:id=""', () => `w:id="${id}"`) : tag
    return closed ? first : first + last
  })
}

/** Without the marks of where a move began and ended once none of what it moved is tracked. */
function withoutSettledMoves(xml: string, original: string): string {
  for (const side of ['moveFrom', 'moveTo']) {
    const moved = new RegExp(`<w:${side}[\\s>]`)
    if (!moved.test(original)) continue
    const range = new RegExp(
      `(<w:${side}RangeStart\\b[^>]*?\\bw:id="([^"]*)"[^>]*>)([\\s\\S]*?)<w:${side}RangeEnd\\b[^>]*?\\bw:id="\\2"[^>]*/>`,
      'g',
    )
    const held = new Set(
      [...original.matchAll(range)].flatMap((m) => (moved.test(m[3]!) ? m[2] : [])),
    )
    xml = xml.replace(range, (whole, _start, id, inner) =>
      held.has(id) && !moved.test(inner) ? inner : whole,
    )
    if (moved.test(xml)) continue
    const name = `w:(?:m|customXmlM)${side.slice(1)}Range(?:Start|End)`
    xml = xml.replace(new RegExp(`<${name}\\b[^>]*?(?:/>|>\\s*</${name}>)`, 'g'), '')
  }
  return xml
}

/**
 * The comment markers of a written body: one pair and one reference each, and no range for a
 * comment anchored by its reference alone (LibreOffice): the reader puts it on the run before
 * it, and the rewrite gives every comment a range.
 */
export function settleMarkers(xml: string, original: string): string {
  const idsOf = (re: RegExp) => new Set([...original.matchAll(re)].map((m) => m[1]))
  const ranged = idsOf(/<w:commentRange(?:Start|End)\b[^>]*?w:id="([^"]*)"/g)
  const alone = idsOf(/<w:commentReference\b[^>]*?w:id="([^"]*)"/g)
  for (const id of ranged) alone.delete(id)
  if (alone.size)
    xml = xml.replace(/<w:commentRange(?:Start|End)\b[^>]*?w:id="([^"]*)"[^>]*\/>/g, (tag, id) =>
      alone.has(id) ? '' : tag,
    )
  return withoutSettledMoves(pairedBookmarks(oneMarkerPerComment(xml), original), original)
}
