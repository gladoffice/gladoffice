// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// An edited table cell (docs/spec/docs-source-roundtrip.md, An edited paragraph): each written
// paragraph in the place of the original it came from, inside the content control that held it.
import {
  mergeCellParaFormat,
  mergePPrFormat,
  PPR_CHILD_ORDER,
  setPPrChange,
  splitXmlChildren,
  stripPPrChange,
  xmlSegments,
  type CellParaPatch,
} from '../generate'
import { resolvePropChangeXml } from '../revision-xml'
import type { GeneratedBlock, ParaFormat, Run, TableCell, TableParagraph } from '../types'
import { holdsParagraphs, isRepeatingItem } from './inline-sdt'
import { nestedSegments } from './nested-tables'
import { editedParagraph, joinedParagraph, textOf, typedParagraph } from './paragraph-merge'
import { escapeXmlAttr } from '../xml-utils'
import { EMPTY_SDT, numPrXml } from './values'

type Seg = { start: number; end: number }
export type CellDrawing = { para: number; drawing: number | undefined }
export type CellParaFormat = ParaFormat &
  Pick<TableParagraph, 'styleId' | 'list' | 'pPrChange' | 'pPrRejected'>
type RichPatch = Exclude<CellParaPatch, string | null>

/** a w:pPr with one child put in its place, or taken out (null) */
export function withPPrChild(pPr: string, name: string, xml: string | null): string {
  const open = /^<w:pPr(?: [^>]*)?(?<!\/)>/.exec(pPr)?.[0]
  const children = open ? splitXmlChildren(pPr.slice(open.length, -'</w:pPr>'.length)) : []
  const others = children.filter((child) => child.name !== name)
  if (xml) {
    const rank = PPR_CHILD_ORDER.indexOf(name)
    const at = others.findIndex((child) => PPR_CHILD_ORDER.indexOf(child.name) > rank)
    others.splice(at < 0 ? others.length : at, 0, { name, xml })
  }
  if (!others.length) return ''
  return `${open ?? '<w:pPr>'}${others.map((child) => child.xml).join('')}</w:pPr>`
}

/** the kept properties of a paragraph given another style, level or list, those taken from `fresh` */
export function restyledPPr(
  { rawPPr = '', format }: GeneratedBlock,
  fresh: ReadonlyArray<{ name: string; xml: string }>,
): string {
  const names = ['w:pStyle', 'w:numPr', 'w:outlineLvl']
  // left and right turn with the direction the new style gives, unless the paragraph has its own
  if (format?.bidiInherited && !stripPPrChange(rawPPr).includes('<w:bidi ')) names.push('w:jc')
  return names.reduce(
    (pPr, name) => withPPrChild(pPr, name, fresh.find((child) => child.name === name)?.xml ?? null),
    rawPPr,
  )
}

const inShell = (shell: TableParagraph['shell'], xml: string) =>
  shell ? shell.openXml + xml + shell.closeXml : xml

/** the properties of a cell paragraph opened as `was`: only what is other in `now` is written */
export function cellPPr(raw: string, now: CellParaFormat, was: CellParaFormat = {}): string {
  if (now.pPrRejected) raw = resolvePropChangeXml(raw, 'w:pPrChange', 'reject')
  const differs = (key: 'styleId' | 'list' | 'dropCap' | 'pPrChange') =>
    JSON.stringify(now[key] ?? null) !== JSON.stringify(was[key] ?? null)
  const style = differs('styleId')
  // left and right turn with the direction the style gives, unless the paragraph has its own
  const { bidiInherited } = style && !stripPPrChange(raw).includes('<w:bidi ') ? now : was
  let out = mergeCellParaFormat(raw, { ...now, bidiInherited }, was)
  if (style) {
    const xml = now.styleId ? `<w:pStyle w:val="${escapeXmlAttr(now.styleId)}"/>` : null
    out = withPPrChild(out, 'w:pStyle', xml)
  }
  // the list of the old style is written with the new one; one the style alone gives is switched off
  if (differs('list') || (style && now.list)) {
    // the paragraph's own list may stand over one of its style, which would come back
    const own = out.includes('<w:numPr>') && !out.includes('<w:pStyle ')
    const off = !now.list && (style || own)
    out = withPPrChild(out, 'w:numPr', off ? null : numPrXml(now.list))
  }
  if (differs('dropCap'))
    out = now.dropCap
      ? mergePPrFormat(out || '<w:pPr></w:pPr>', now, was, new Set(['w:framePr']))
      : withPPrChild(out, 'w:framePr', null)
  if (!differs('pPrChange')) return out
  return now.pPrChange ? setPPrChange(out, now.pPrChange) : stripPPrChange(out)
}

/** what is put after a paragraph in a content control: inside the first control that `takes` it, by
 * its w:sdtPr, else after those that end with the paragraph */
function placeAfter(tcXml: string, seg: Seg, takes: (sdtPr: string) => boolean): number {
  const open: number[] = []
  for (const m of tcXml.slice(0, seg.start).matchAll(/<w:sdt[\s>]|<\/w:sdt>/g))
    if (m[0][1] === '/') open.pop()
    else open.push(m.index)
  let at = seg.end
  for (const start of open.reverse()) {
    const close = /^\s*<\/w:sdtContent>\s*<\/w:sdt>/.exec(tcXml.slice(at))
    if (!close || takes(tcXml.slice(start, tcXml.indexOf('</w:sdtPr>', start)))) break
    at += close[0].length
  }
  return at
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

/** a cell typed in is plain text: the pictures it had stand after the text of their paragraph, on
 * the page and in the file */
export function typedParas(cell: TableCell): TableParagraph[] | undefined {
  const { typedOver = [], align, bold, color } = cell
  const paras = cell.paras.length ? cell.paras : ['']
  const last = paras.length - 1
  const pictures = typedOver.flatMap(({ runs }, i) =>
    runs.flatMap(({ image }) =>
      image ? [{ at: Math.min(i, last), run: { text: '', image } }] : [],
    ),
  )
  if (!pictures.length) return undefined
  return paras.map((text, i) => ({
    align,
    runs: [
      ...(text ? [{ text, bold, color }] : []),
      ...pictures.filter(({ at }) => at === i).map(({ run }) => run),
    ],
  }))
}

/** `drawing` counts as the reader does, past every fallback. */
export function withoutDrawings(tcXml: string, gone: readonly CellDrawing[]): string {
  const tables = nestedSegments(tcXml, 0)
  const read = tcXml.replace(/<mc:Fallback[\s\S]*?<\/mc:Fallback>/g, (f) => ' '.repeat(f.length))
  const paras = xmlSegments(tcXml, 'w:p', 0, tcXml.length).filter(
    (p) => !tables.some((t) => t.start < p.start && p.end < t.end),
  )
  const shapes = new Set<Seg>()
  const cuts = gone.flatMap(({ para, drawing }) => {
    const p = paras[para]
    if (!p) return []
    if (drawing !== undefined) return xmlSegments(read, 'w:drawing', p.start, p.end)[drawing] ?? []
    shapes.add(p)
    return []
  })
  // a choice goes with its fallback once none of its drawings stays
  const choices = xmlSegments(tcXml, 'mc:AlternateContent', 0, tcXml.length).filter((choice) => {
    const held = xmlSegments(read, 'w:drawing', choice.start, choice.end)
    return held.length && held.every(({ start }) => cuts.some((cut) => cut.start === start))
  })
  // The editor removes all boxes of a paragraph together. Cut the individual shapes
  // (including VML twins) so other members of their groups stay.
  for (const p of shapes) {
    const boxes = xmlSegments(tcXml, 'w:txbxContent', p.start, p.end)
    const paths = xmlSegments(tcXml, 'v:textpath', p.start, p.end)
    boxes.push(
      ...paths.filter(({ start, end }) => /\sstring="[^"]+"/.test(tcXml.slice(start, end))),
    )
    for (const tag of ['wps:wsp', 'v:shape', 'v:rect', 'v:roundrect', 'v:oval'])
      for (const shape of xmlSegments(tcXml, tag, p.start, p.end))
        if (boxes.some((box) => shape.start < box.start && box.end < shape.end)) cuts.push(shape)
  }
  const all = cuts.concat(choices)
  return all
    .filter((cut) => !all.some((c) => c.start < cut.start && cut.end < c.end))
    .sort((a, b) => b.start - a.start)
    .reduce((xml, cut) => xml.slice(0, cut.start) + xml.slice(cut.end), tcXml)
}

/**
 * The cell with its paragraphs `paras`; `write` makes one with the properties of `template`.
 * What a removed or joined original holds beside its text goes with the paragraph before it, and
 * what stands between the paragraphs stays. A patch that has only text, as of a nested table, is
 * typed in its original. Null for another one without the paragraphs as `opened`.
 */
export function editedCell(
  tcXml: string,
  segs: readonly Seg[],
  paras: readonly CellParaPatch[],
  cell: TableCell | undefined,
  lineSources: TableCell['lineSources'],
  write: (patch: RichPatch | string, template: string) => string,
): string | null {
  const opened = cell?.richParas
  const aligned = paras.length === segs.length
  if (!paras.length || !segs.length || (!aligned && paras.includes(null))) return null
  const patches = paras.map((entry) => (typeof entry === 'string' ? null : entry))
  if (opened?.length !== segs.length && patches.some(Boolean)) return null
  const originals = segs.map((seg) => tcXml.slice(seg.start, seg.end))
  // of plain texts those at the end that stayed are told by their text, the others by their place;
  // the line of a cleared cell is its first, so that a control round that one stays
  let tail = 0
  if (!lineSources && !aligned && paras.some(Boolean))
    while (tail < segs.length && paras.at(-1 - tail) === textOf(originals.at(-1 - tail)!)) tail++
  const placeOf = (i: number) => {
    if (lineSources) return lineSources[i]![0] ?? -1
    return i >= paras.length - tail
      ? i - paras.length + segs.length
      : i < segs.length - tail
        ? i
        : -1
  }

  // the original each was opened as; a new one, or one moved before an earlier one, has none
  let last = 0
  const sources = patches.map((entry, i) => {
    const source = entry ? (entry.source ?? (aligned && !entry.format ? i : -1)) : placeOf(i)
    return source >= last && source < segs.length ? (last = source) : undefined
  })
  let place = sources.find((source) => source !== undefined) ?? 0
  const places = sources.map((source) => (place = source ?? place))
  const commentsOf = (paragraphs: readonly ({ runs: Run[] } | null)[] = []) =>
    paragraphs.flatMap((paragraph) => paragraph?.runs.flatMap((run) => run.commentIds ?? []) ?? [])
  const contributing = lineSources && new Set(lineSources.flat())
  const texts = contributing ? [] : originals.map(textOf)
  const left = paras.filter((text) => typeof text === 'string')
  // plain texts do not tell their originals: one is surely gone when what is left are whole other ones
  const isSure = !aligned && left.every((text) => !text || texts.includes(text))
  const isKept = (i: number) => {
    if (contributing) return contributing.has(i)
    return left.length
      ? !isSure || left.some((text) => text.includes(texts[i]!))
      : places.includes(i)
  }
  // a comment goes with the paragraph taken out, unless it is on another one of the cell too
  const stays = commentsOf(opened?.filter((_, i) => isKept(i)))
  const gone = new Set(commentsOf(opened).filter((id) => !stays.includes(id)))
  const carried = new Set([...commentsOf(patches), ...gone])

  /** the controls that hold the original `i` and nothing else, for one written elsewhere */
  const around = (i: number) => {
    let [before, after] = [tcXml.slice(0, segs[i]!.start), tcXml.slice(segs[i]!.end)]
    const shell = { openXml: '', closeXml: '' }
    for (;;) {
      const open = /<w:sdt(?:\s[^>]*)?>(?:(?!<w:sdt[\s>]|<\/w:sdt>)[^])*<w:sdtContent>\s*$/.exec(
        before,
      )
      const close = /^\s*<\/w:sdtContent>\s*<\/w:sdt>/.exec(after)
      if (!open || !close) return shell
      shell.openXml = open[0] + shell.openXml
      shell.closeXml += close[0]
      before = before.slice(0, open.index)
      after = after.slice(close[0].length)
    }
  }

  /** patch `w` as the original `i`, with those the edit removed after it (or before the first) */
  const kept = (w: number, i: number) => {
    const [entry, text] = [patches[w], paras[w]]
    if (text === null) return originals[i]!
    const from = i === places[0] ? 0 : i
    const to = places.find((at) => at > i) ?? segs.length
    // Deleted neighbours still contribute bookmarks and pictures, but their text
    // must not take the replacement meant for the surviving comment range.
    const group = originals.slice(from, to)
    if (contributing)
      group.forEach((xml, j) => {
        if (!isKept(from + j)) group[j] = typedParagraph(xml, '', () => '<w:p/>', gone)
      })
    const original = joinedParagraph(group, i - from)
    if (!entry)
      return typedParagraph(original, text as string, (typed) => write(typed, original), gone)
    const now = write(entry, originals[i]!)
    // Otherwise a joined neighbour's old anchor looks like markup the editor never saw.
    const joined = opened!.slice(from, to)
    const runs = joined.flatMap((paragraph) => paragraph.runs)
    const names =
      entry.bookmarks &&
      joined.flatMap(({ hiddenBookmarks, bookmarks }) => [
        ...(hiddenBookmarks ?? []),
        ...(bookmarks ?? []),
      ])
    const was = write({ runs, bookmarks: names }, originals[i]!)
    return inShell(entry.shell, editedParagraph(original, was, now, carried))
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
    // one put in from elsewhere has settings of its own, and the control it came in
    const fresh = (ws: number[]) =>
      ws
        .map((w) => {
          const { source, format, shell } = patches[w] ?? {}
          const own = source === undefined && format
          const xml = paras[w] === null ? '' : write(paras[w]!, own ? '' : originals[source ?? i]!)
          // Enter after the move: the first half has the control
          const isMoved =
            source !== undefined &&
            !places.includes(source) &&
            patches.findIndex((patch) => patch?.source === source) === w
          return inShell(shell ?? (isMoved ? around(source) : undefined), xml)
        })
        .join('')
    const before = lead ? startAt(tcXml, seg, cursor) : seg.start
    // the parts of an Enter stay in a control that can hold them, one put in from elsewhere does not
    let parts = group.length
    while (parts > lead + 1 && sources[group[parts - 1]!] === undefined) parts--
    const split = parts > lead + 1 ? placeAfter(tcXml, seg, holdsParagraphs) : seg.end
    const end = parts < group.length ? placeAfter(tcXml, seg, isRepeatingItem) : split
    out +=
      tcXml.slice(cursor, before) +
      fresh(group.slice(0, lead)) +
      tcXml.slice(before, seg.start) +
      kept(group[lead]!, i) +
      tcXml.slice(seg.end, split) +
      fresh(group.slice(lead + 1, parts)) +
      tcXml.slice(split, end) +
      fresh(group.slice(parts))
    cursor = end
  })
  out += tcXml.slice(cursor)
  // a control whose only paragraph was removed goes with it
  return originals.every((_, i) => places.includes(i)) ? out : withoutEmptied(tcXml, out)
}
