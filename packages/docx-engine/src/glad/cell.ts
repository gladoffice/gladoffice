// SPDX-License-Identifier: Apache-2.0
// An edited table cell (docs/spec/docs-source-roundtrip.md, An edited paragraph): each written
// paragraph in the place of the original it came from, inside the content control that held it.
import type { CellParaPatch } from '../generate'
import type { TableParagraph } from '../types'
import { lostMarkers, withMarkers } from './markers'
import { joinedParagraph, mergeParagraph } from './paragraph-merge'
import { EMPTY_SDT } from './values'

type Seg = { start: number; end: number }
type RichPatch = Exclude<CellParaPatch, string | null>

/** a paragraph split from one in a content control: inside a repeating-section item, as
 * Word's own Enter there adds to the item; else after the controls that end with it */
function splitAt(tcXml: string, seg: Seg): number {
  const open: number[] = []
  for (const m of tcXml.slice(0, seg.start).matchAll(/<w:sdt[\s>]|<\/w:sdt>/g))
    if (m[0][1] === '/') open.pop()
    else open.push(m.index)
  const inner = open.at(-1)
  const pr = inner === undefined ? '' : tcXml.slice(inner, tcXml.indexOf('</w:sdtPr>', inner))
  if (pr.includes('<w15:repeatingSectionItem')) return seg.end
  return seg.end + /^(?:\s*<\/w:sdtContent>\s*<\/w:sdt>)*/.exec(tcXml.slice(seg.end))![0].length
}

/** the new empty paragraphs of Enter at the very start of one in a content control: before
 * the controls that start with it, but inside a repeating-section item */
function startAt(tcXml: string, seg: Seg, from: number): number {
  for (let at = seg.start, first = true; ; first = false) {
    const head = tcXml.slice(from, at)
    const content = /<w:sdtContent>\s*$/.exec(head)
    const open = content
      ? Math.max(
          head.lastIndexOf('<w:sdt>', content.index),
          head.lastIndexOf('<w:sdt ', content.index),
        )
      : -1
    if (
      open < 0 ||
      (first && head.slice(open, content!.index).includes('<w15:repeatingSectionItem'))
    )
      return at
    at = from + open
  }
}

/**
 * The cell with its paragraphs `paras`; `write` makes one with the properties of `template`.
 * What a removed or joined original holds beside its text goes with the paragraph before it, and
 * what stands between the paragraphs stays. Null without the paragraphs as `opened`, or for a
 * patch that has only text.
 */
export function editedCell(
  tcXml: string,
  segs: readonly Seg[],
  paras: readonly CellParaPatch[],
  opened: readonly TableParagraph[] | undefined,
  write: (patch: RichPatch, template: string) => string,
): string | null {
  const aligned = paras.length === segs.length
  if (!paras.length || !segs.length || opened?.length !== segs.length) return null
  if (paras.some((entry) => typeof entry === 'string' || (entry === null && !aligned))) return null
  const patches = paras as readonly (RichPatch | null)[]
  const originals = segs.map((seg) => tcXml.slice(seg.start, seg.end))

  // the original each was opened as; a new one, or one moved before an earlier one, has none
  let last = 0
  const sources = patches.map((entry, i) => {
    const source = entry?.source ?? (aligned ? i : -1)
    return source >= last && source < segs.length ? (last = source) : undefined
  })
  let place = sources.find((source) => source !== undefined) ?? 0
  const places = sources.map((source) => (place = source ?? place))
  const carried = new Set(
    patches.flatMap((entry) => (entry ? entry.runs.flatMap((run) => run.commentIds ?? []) : [])),
  )

  /** patch `w` as the original `i`, with those the edit removed after it (or before the first) */
  const kept = (w: number, i: number) => {
    const entry = patches[w]
    if (!entry) return originals[i]!
    const from = i === places[0] ? 0 : i
    const to = places.find((at) => at > i) ?? segs.length
    const original = joinedParagraph(originals.slice(from, to), i - from)
    const now = write(entry, originals[i]!)
    const runs = opened.slice(from, to).flatMap((paragraph) => paragraph.runs)
    return (
      mergeParagraph(original, write({ runs }, originals[i]!), now, carried) ??
      withMarkers(now, lostMarkers(original, now, { carried }))
    )
  }

  let out = ''
  let cursor = 0
  segs.forEach((seg, i) => {
    const group = places.flatMap((at, w) => (at === i ? [w] : []))
    if (!group.length) {
      out += tcXml.slice(cursor, seg.start)
      cursor = seg.end
      return
    }
    // of the parts of an Enter, the first not made at the very start of the original is it
    const own = group.findIndex((w) => sources[w] !== undefined && !patches[w]?.before)
    const lead = own < 0 ? group.length - 1 : own
    const fresh = (ws: number[]) =>
      ws.map((w) => (patches[w] ? write(patches[w], originals[i]!) : '')).join('')
    const before = lead ? startAt(tcXml, seg, cursor) : seg.start
    const at = group.length > lead + 1 ? splitAt(tcXml, seg) : seg.end
    out +=
      tcXml.slice(cursor, before) +
      fresh(group.slice(0, lead)) +
      tcXml.slice(before, seg.start) +
      kept(group[lead]!, i) +
      tcXml.slice(seg.end, at) +
      fresh(group.slice(lead + 1))
    cursor = at
  })
  out += tcXml.slice(cursor)
  // a control whose only paragraph was removed goes with it
  if (originals.every((_, i) => places.includes(i)) || EMPTY_SDT.test(tcXml)) return out
  for (let prev = ''; prev !== out;) [prev, out] = [out, out.replace(EMPTY_SDT, '')]
  return out
}
