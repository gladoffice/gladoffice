// SPDX-License-Identifier: Apache-2.0
/** the children of p:sld in the schema's order */
const ORDER = ['p:cSld', 'p:clrMapOvr', 'p:transition', 'p:timing', 'p:extLst']
const WRITTEN = /<p:(?:clrMapOvr|transition|timing)\b/
const TAG =
  /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)([\w:.-]+)((?:[^<>"']|"[^"]*"|'[^']*')*)>/g

interface Part {
  rank: number
  start: number
  end: number
  /** a child of p:sld, bare or as the choice of an mc:AlternateContent */
  own: boolean
}

/** p:sld's children, and those of the three that stand anywhere else; none in damaged XML */
function slideParts(xml: string): Part[] {
  const parts: Part[] = []
  const open: Array<{ name: string; start: number; part?: Part }> = []
  for (const m of xml.matchAll(TAG)) {
    if (!m[2]) continue
    const end = m.index + m[0].length
    if (m[1]) {
      const closed = open.pop()
      if (closed?.name !== m[2]) return []
      if (closed.part) closed.part.end = end
      continue
    }
    const tag: (typeof open)[number] = { name: m[2], start: m.index }
    const wrapper = open.at(-2)?.name === 'mc:AlternateContent' ? open.at(-2) : undefined
    const block = wrapper ?? tag
    const own = open.length === (wrapper ? 3 : 1)
    const rank = ORDER.indexOf(tag.name)
    if (open.length && !block.part && rank >= 0 && (own || WRITTEN.test(m[0])))
      parts.push((block.part = { rank, start: block.start, end, own }))
    if (!m[3]!.endsWith('/')) open.push(tag)
  }
  return open.length ? [] : parts
}

/**
 * A changed slide with p:clrMapOvr, p:transition and p:timing where the schema has them.
 * Upstream finds their place by the first or last text that looks right, which can be inside
 * p:cSld or a transition, and PowerPoint repairs such a file. Damaged XML stays as it is: the
 * save refuses it (./save-check).
 */
export function slideInOrder(xml: string): string {
  while (WRITTEN.test(xml)) {
    const parts = slideParts(xml)
    const wrong = parts.find(
      (p, i) => !p.own || parts.slice(0, i).some((before) => before.own && before.rank > p.rank),
    )
    const next = wrong && parts.find((p) => p.own && p.rank > wrong.rank)
    const at = next?.start ?? xml.lastIndexOf('</p:sld>')
    if (!wrong || at < 0) break
    const text = xml.slice(wrong.start, wrong.end)
    const rest = xml.slice(0, wrong.start) + xml.slice(wrong.end)
    const to = at > wrong.start ? at - text.length : at
    xml = rest.slice(0, to) + text + rest.slice(to)
  }
  return xml
}
