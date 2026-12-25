// SPDX-License-Identifier: Apache-2.0
// Where the written paragraphs of an edited table cell go: each beside or in place of the
// original it came from, inside the content control that held it, with that original's
// bookmarks and comment markers (docs/spec/docs-source-roundtrip.md, Writer hygiene).
import { paragraphPermMarkers } from '../perm-ranges'
import { xmlSegments, type CellParaPatch } from '../generate'
import { lostMarkers, withMarkers, type Markers } from './markers'
import { EMPTY_SDT } from './values'

type Seg = { start: number; end: number }
export type CellDrawing = { para: number; drawing: number }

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

/** `out`, the cell `tcXml` after a cut, without the controls the cut emptied, and never
 * without a paragraph: Word asks for one */
export function withoutEmptied(tcXml: string, out: string): string {
  if (!EMPTY_SDT.test(tcXml))
    for (let prev = ''; prev !== out;) [prev, out] = [out, out.replace(EMPTY_SDT, '')]
  return /<w:p[\s/>]/.test(out) ? out : out.replace(/<\/w:tc>$/, '<w:p/></w:tc>')
}

/** the cell without those drawings: `drawing` counts as the reader does, past every fallback;
 * whatever else the paragraph holds stays, and all of it beside a nested table */
export function withoutDrawings(tcXml: string, gone: readonly CellDrawing[]): string {
  if (/<w:tbl[\s>]/.test(tcXml)) return tcXml
  const read = tcXml.replace(/<mc:Fallback[\s\S]*?<\/mc:Fallback>/g, (f) => ' '.repeat(f.length))
  const paras = xmlSegments(tcXml, 'w:p', 0, tcXml.length)
  // with its fallback, but one of several drawings in a choice goes by itself
  const choices = xmlSegments(tcXml, 'mc:AlternateContent', 0, tcXml.length).filter(
    ({ start, end }) => xmlSegments(read, 'w:drawing', start, end).length === 1,
  )
  return gone
    .flatMap(({ para, drawing }) => {
      const p = paras[para]
      const at = p && xmlSegments(read, 'w:drawing', p.start, p.end)[drawing]
      return at ? [choices.find((c) => c.start < at.start && at.end < c.end) ?? at] : []
    })
    .sort((a, b) => b.start - a.start)
    .reduce((xml, cut) => xml.slice(0, cut.start) + xml.slice(cut.end), tcXml)
}

export function cellPlacement(tcXml: string, paras: readonly CellParaPatch[], segs: Seg[]) {
  const originals = segs.map((seg) => tcXml.slice(seg.start, seg.end))
  const aligned = paras.length === originals.length
  // each written paragraph's original: index for index, or the one it was opened as (after
  // Enter, or with others removed or joined to it), the originals in order
  const sources = paras.map((entry, i) =>
    entry && typeof entry === 'object' && entry.source !== undefined
      ? entry.source
      : aligned
        ? i
        : undefined,
  )
  const home = sources.every(
    (s, i) => typeof s === 'number' && s < originals.length && (i ? s >= sources[i - 1]! : s >= 0),
  )
    ? (sources as number[])
    : null
  // the written paragraph that takes an original's markers and drawings: its own first one,
  // else (removed) the one it was joined to, before it or else after it
  const owner = originals.map((_, o) => {
    if (!home) return 0
    const own = home.indexOf(o)
    if (own >= 0) return own
    const before = home.filter((s) => s < o).at(-1)
    return before === undefined ? 0 : home.indexOf(before)
  })
  // the part of an Enter that keeps the original's place: the first not made by Enter at the
  // very start of it
  const keeper = (group: number[]) => {
    const at = group.findIndex((w) => {
      const entry = paras[w]
      return !(entry && typeof entry === 'object' && entry.before)
    })
    return at < 0 ? group.length - 1 : at
  }
  /** what each original holds beside its runs, and the rewrite (`written`) lost */
  const marksOf = (written: string): Markers[] => {
    const carried = new Set(
      paras.flatMap((entry) =>
        entry && typeof entry === 'object' ? entry.runs.flatMap((r) => r.commentIds ?? []) : [],
      ),
    )
    return originals.map((p, i) => {
      if (paras[i] === null) return { starts: '', ends: '' }
      const lost = lostMarkers(p, written, { carried, whole: originals.join('') })
      const perm = paragraphPermMarkers(p)
      const missing = (xml: string[]) => xml.filter((m) => !written.includes(m)).join('')
      return {
        ...lost,
        starts: missing(perm.starts) + lost.starts,
        ends: lost.ends + missing(perm.ends),
      }
    })
  }

  return {
    /** the index of the original whose properties written paragraph `i` takes */
    template: (i: number) => home?.[i] ?? Math.min(i, originals.length - 1),
    /** the indexes of the originals whose drawings and markers written paragraph `i` takes */
    owned: (i: number) => [...originals.keys()].filter((o) => owner[o] === i),

    /** the cell with each original's first paragraph back where it was, so what wraps it (a
     * content control) and the markers between paragraphs stay as read; null when the
     * originals of some paragraphs are not known */
    place(written: readonly string[]): string | null {
      if (!home) return null
      const marks = marksOf(written.join(''))
      let out = ''
      let cursor = 0
      segs.forEach((seg, i) => {
        const group = home.flatMap((s, w) => (s === i ? [w] : []))
        if (!group.length) {
          out += tcXml.slice(cursor, seg.start)
          cursor = seg.end
          return
        }
        const lead = keeper(group)
        const mine = originals.flatMap((_, o) => (owner[o] === group[0] ? [marks[o]!] : []))
        const before = lead ? startAt(tcXml, seg, cursor) : seg.start
        const at = group.length > lead + 1 ? splitAt(tcXml, seg) : seg.end
        const text = (ws: number[]) => ws.map((w) => written[w]).join('')
        out +=
          tcXml.slice(cursor, before) +
          text(group.slice(0, lead)) +
          tcXml.slice(before, seg.start) +
          withMarkers(written[group[lead]!]!, {
            starts: mine.map((m) => m.starts).join(''),
            ends: mine.map((m) => m.ends).join(''),
            nested: mine.flatMap((m) => m.nested ?? []),
          }) +
          tcXml.slice(seg.end, at) +
          text(group.slice(lead + 1))
        cursor = at
      })
      out += tcXml.slice(cursor)
      // a control whose only paragraph was removed goes with it
      return originals.every((_, o) => home.includes(o)) ? out : withoutEmptied(tcXml, out)
    },

    /** the paragraphs, the first one with the markers of every original and of the cell itself */
    gathered(written: readonly string[]): string[] {
      const marks = marksOf(written.join(''))
      const between = (from: number, to: number) =>
        tcXml
          .slice(from, to)
          .match(/<w:(?:bookmark|commentRange)(?:Start|End)\b[^>]*\/>/g)
          ?.join('') ?? ''
      return written.map((p, i) =>
        i > 0
          ? p
          : withMarkers(p, {
              starts: marks
                .map((m, o) => between(o ? segs[o - 1]!.end : 0, segs[o]!.start) + m.starts)
                .join(''),
              ends:
                marks.map((m) => m.ends).join('') + between(segs.at(-1)?.end ?? 0, tcXml.length),
              nested: marks.flatMap((m) => m.nested ?? []),
            }),
      )
    },
  }
}
