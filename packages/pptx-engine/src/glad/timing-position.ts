// SPDX-License-Identifier: Apache-2.0
/** End of the balanced `tag` element whose open tag starts at `from`; -1 when unclosed. */
function elementEnd(xml: string, from: number, tag: string): number {
  const re = new RegExp(`<!--[\\s\\S]*?-->|<(/?)${tag}\\b[^>]*?(/?)>`, 'g')
  re.lastIndex = from
  let depth = 0
  for (let m; (m = re.exec(xml));) {
    if (m[0].startsWith('<!--')) continue
    if (m[1]) depth--
    else if (!m[2]) depth++
    if (depth === 0) return re.lastIndex
  }
  return -1
}

/** A bodySuffix whose <p:timing> is new, with it where it belongs */
export function placeNewTiming(before: string, after: string): string {
  const timing = /<p:timing\b[^>]*>[\s\S]*?<\/p:timing>/
  const added = timing.test(before) ? null : timing.exec(after)
  if (!added) return after
  const rest = after.slice(0, added.index) + after.slice(added.index + added[0].length)
  const at = timingInsertPos(rest)
  return at < 0 ? after : rest.slice(0, at) + added[0] + rest.slice(at)
}

/**
 * Where a new <p:timing> goes in a bodySuffix: after </p:cSld>, <p:clrMapOvr> and the
 * transition (bare or in its mc:AlternateContent wrapper), before a slide-level
 * <p:extLst>. A bodySuffix starts inside p:spTree, so p:cSld's own extLst (PowerPoint's
 * p14:creationId) comes before </p:cSld> and is never the anchor. Falls back to before
 * </p:sld>; -1 when neither is there.
 */
export function timingInsertPos(bodySuffix: string): number {
  const cSldEnd = bodySuffix.indexOf('</p:cSld>')
  if (cSldEnd < 0) return bodySuffix.lastIndexOf('</p:sld>')
  let at = cSldEnd + '</p:cSld>'.length
  const next = /\s*(?:<!--[\s\S]*?-->\s*)*<(p:clrMapOvr|p:transition|mc:AlternateContent)\b/y
  for (;;) {
    next.lastIndex = at
    const m = next.exec(bodySuffix)
    if (!m) return at
    const start = m.index + m[0].length - m[1]!.length - 1
    if (
      m[1] === 'mc:AlternateContent' &&
      !/^<mc:AlternateContent\b[^>]*>\s*<mc:Choice\b[^>]*>\s*<p:transition\b/.test(
        bodySuffix.slice(start),
      )
    )
      return at
    const end = elementEnd(bodySuffix, start, m[1]!)
    if (end < 0) return at
    at = end
  }
}
