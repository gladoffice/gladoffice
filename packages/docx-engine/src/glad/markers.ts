// SPDX-License-Identifier: Apache-2.0
// The markers of ranges in a written body: one pair and one reference for each comment, none for a
// move that is settled (docs/spec/docs-source-roundtrip.md, Writer hygiene).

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

/** Without the marks of where moves began or ended once none of the moved content is tracked. */
function withoutSettledMoves(xml: string, original: string): string {
  for (const side of ['moveFrom', 'moveTo']) {
    const moved = new RegExp(`<w:${side}[\\s>]`)
    if (!moved.test(original) || moved.test(xml)) continue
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
  return withoutSettledMoves(oneMarkerPerComment(xml), original)
}
