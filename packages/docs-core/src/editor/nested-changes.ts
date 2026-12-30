// SPDX-License-Identifier: Apache-2.0
// Track Changes in the cells of a nested table, which the document holds as one node with a model:
// typed text is compared with the runs the cell had (docs-word-fidelity.md, 10). Loaded when a
// person first goes into such a cell (nested-review.ts).
import type {
  RevisionInfo,
  Run,
  TableCell,
  TableModel,
  TableParagraph,
} from '@gladoffice/docx-engine'
import type { RevisionRange } from './revision-fields'

/** A cell is read as one text, in which this ends each paragraph but the last. */
const BREAK = '\u2029'
/** `ends`: the paragraph whose mark a break is; none for a new one */
type Piece = Run & { ends?: TableParagraph }

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const textOf = (runs: readonly Run[]) => runs.map(({ text }) => text).join('')

/** text that stands for something else: it stays or goes as a whole */
const isWhole = (run: Run) =>
  !!(run.refField || run.instrField || run.sym || run.eqLayout || run.ptab || run.sdtCheckboxXml)

const cutsPair = (text: string, at: number) =>
  /[\ud800-\udbff]/.test(text[at - 1] ?? '') && /[\udc00-\udfff]/.test(text[at] ?? '')

/** `text` in the look of `model`; a link, comment or control goes round it that is on both sides */
function typedRun(text: string, model: Run = { text }, before?: Run, after?: Run): Run {
  const { rawRPr, styleId, bold, italic, color, font, fontAscii, sizeHalfPoints } = model
  if (isWhole(model))
    return { text, rawRPr, styleId, bold, italic, color, font, fontAscii, sizeHalfPoints }
  const run: Run = { ...model, text }
  for (const key of ['ins', 'del', 'rPrChange', 'was', 'image'] as const) delete run[key]
  for (const key of ['commentIds', 'link', 'sdt'] as const)
    if (!before?.[key] || !same(before[key], after?.[key])) delete run[key]
  return run
}

/**
 * The runs after their shown text became `text`. With `by`, what went is struck and what came is
 * marked inserted; one's own insertion goes outright, and struck text stays struck.
 */
export function typedRuns(
  runs: readonly Piece[],
  text: string,
  by: RevisionInfo | null,
  isShown: (run: Run) => boolean = () => true,
): Piece[] {
  const old = textOf(runs.filter(isShown))
  if (old === text) return [...runs]
  const most = Math.min(old.length, text.length)
  let from = 0
  while (from < most && old[from] === text[from]) from++
  if (cutsPair(old, from) || cutsPair(text, from)) from--
  let left = 0
  while (left < most - from && old.at(-1 - left) === text.at(-1 - left)) left++
  if (cutsPair(old, old.length - left) || cutsPair(text, text.length - left)) left--
  let to = old.length - left
  let at = 0
  for (const run of runs.filter(isShown)) {
    const end = at + run.text.length
    if (isWhole(run) && from < end && to > at) {
      from = Math.min(from, at)
      to = Math.max(to, end)
    }
    at = end
  }
  const typed = text.slice(from, text.length - (old.length - to))

  // cut at both ends of the change
  at = 0
  const pieces = runs.flatMap((run) => {
    if (!isShown(run) || !run.text) return [{ run, at: -1 }]
    const [start, end] = [at, (at += run.text.length)]
    const cuts = [start, ...[from, to].filter((cut) => cut > start && cut < end), end]
    return cuts.slice(1).flatMap((cut, i) => {
      const part = run.text.slice(cuts[i]! - start, cut - start)
      return part ? [{ run: part === run.text ? run : { ...run, text: part }, at: cuts[i]! }] : []
    })
  })
  const texts = pieces.filter((piece) => piece.at >= 0)
  const before = texts.filter((piece) => piece.at < from).at(-1)
  const after = texts.find((piece) => piece.at >= to)
  const gone = texts.filter((piece) => piece.at >= from && piece.at < to)
  const model = [...gone, before, after].find((piece) => piece && piece.run.text !== BREAK)
  const out = pieces.map((piece) => {
    const { run } = piece
    if (!gone.includes(piece) || run.del) return [run]
    return by && run.ins?.author !== by.author ? [{ ...run, del: by }] : []
  })
  if (typed) {
    const run = typedRun(typed, model?.run, before?.run, after?.run)
    const last = gone.at(-1) ?? before
    const place = last ? pieces.indexOf(last) + 1 : after ? pieces.indexOf(after) : pieces.length
    out.splice(place, 0, [by ? { ...run, ins: by } : run])
  }
  return out.flat()
}

const withMark = (paragraph: TableParagraph, { ins, del }: Pick<Run, 'ins' | 'del'>) => ({
  ...paragraph,
  paraMarkIns: ins,
  paraMarkDel: del,
})

const markOf = (ends: TableParagraph): Piece => {
  return { text: BREAK, ins: ends.paraMarkIns, del: ends.paraMarkDel, ends }
}

const joined = (paragraphs: readonly TableParagraph[]): Piece[] =>
  paragraphs.flatMap((ends, i) => [...(i ? [markOf(paragraphs[i - 1]!)] : []), ...ends.runs])

/** The paragraphs of `pieces`, the last with the mark of `end`: as in Word, a paragraph has the
 *  settings of the mark that ends it. */
function parted(pieces: readonly Piece[], end: TableParagraph): TableParagraph[] {
  const out: TableParagraph[] = []
  let runs: Run[] = []
  const marks = pieces.flatMap(({ ends }) => ends ?? [])
  for (const { ends, ...run } of pieces) {
    if (ends) {
      marks.shift()
      out.push(withMark({ ...ends, runs }, run))
      runs = []
      continue
    }
    run.text.split(BREAK).forEach((text, i) => {
      if (i) {
        const { bookmarks: _b, hiddenBookmarks: _h, ...split } = marks[0] ?? end
        out.push(withMark({ ...split, runs }, run))
        runs = []
      }
      if (text || !run.text) runs.push({ ...run, text })
    })
  }
  return [...out, { ...end, runs }]
}

const withParagraphs = (cell: TableCell, richParas: TableParagraph[]): TableCell => ({
  ...cell,
  richParas,
  paras: richParas.map(({ runs }) => textOf(runs)),
})

/**
 * A cell after its lines became `lines`, each made of the paragraphs `sources` names (none: a new
 * one). Null for a cell without runs to compare with.
 */
export function typedCell(
  cell: TableCell,
  lines: readonly string[],
  sources: readonly number[][],
  by: RevisionInfo | null,
  isShown: (run: Run) => boolean = () => true,
): TableCell | null {
  const { typedOver, lineSources, ...own } = cell
  // typed in before without a record of it
  const earlier = typedOver && {
    lines: cell.paras,
    sources: lineSources ?? cell.paras.map((_, i) => (i < typedOver.length ? [i] : [])),
  }
  const opened =
    cell.richParas ??
    (earlier &&
      typedCell({ ...own, richParas: typedOver }, earlier.lines, earlier.sources, null)?.richParas)
  if (!opened?.length) return null
  const last = opened.length - 1

  // lines that share a paragraph, or have none, are read as one text
  const groups: { to: number; lines: string[] }[] = []
  lines.forEach((line, i) => {
    const from = Math.min(...sources[i]!, last + 1)
    const to = Math.max(...sources[i]!, 0)
    const group = groups.at(-1)
    if (!group || (from <= last && from > group.to)) groups.push({ to, lines: [line] })
    else {
      group.lines.push(line)
      group.to = Math.max(group.to, to)
    }
  })
  let from = 0
  const richParas = groups.flatMap((group, i) => {
    // with the paragraphs after it that have no line any more
    const next = groups[i + 1]
    const nextFrom = next ? Math.min(...sources.flat().filter((at) => at > group.to)) : last + 1
    const paragraphs = opened
      .slice(from, nextFrom)
      .map((paragraph, j) => ({ ...paragraph, source: paragraph.source ?? from + j }))
    from = nextFrom
    const end = paragraphs.at(-1)!
    const [pieces, text] = [joined(paragraphs), group.lines.join(BREAK)]
    const isRead = (run: Run) => run.text === BREAK || isShown(run)
    if (!next) return parted(typedRuns(pieces, text, by, isRead), end)
    // with its last mark, so that a paragraph taken out goes with its own
    const typed = typedRuns([...pieces, markOf(end)], text + BREAK, by, isRead)
    return parted(typed, end).slice(0, -1)
  })
  const isAsRead =
    richParas.length === opened.length &&
    richParas.every(({ runs }, i) => same(runs, opened[i]!.runs))
  if (isAsRead) return cell
  return { ...withParagraphs(own, richParas), typedRuns: true }
}

interface NestedChange extends Pick<RevisionRange, 'author' | 'date' | 'insertedBy'> {
  kind: 'ins' | 'del' | 'both'
  text: string
}

/** each change of a cell, with its runs */
function changesIn(pieces: readonly Piece[]): { change: NestedChange; runs: Piece[] }[] {
  const out: ReturnType<typeof changesIn> = []
  let last: NestedChange | undefined
  for (const run of pieces) {
    const { ins, del, image } = run
    const by = del ?? ins
    if (!by) {
      if (run.text || image) last = undefined
      continue
    }
    const kind = ins && del ? 'both' : ins ? 'ins' : 'del'
    const insertedBy = kind === 'both' ? ins!.author : undefined
    const text = run.ends ? '¶' : run.text
    if (last?.kind === kind && last.author === by.author && last.insertedBy === insertedBy) {
      last.text += text
      out.at(-1)!.runs.push(run)
    } else {
      last = { kind, author: by.author, date: by.date, insertedBy, text }
      out.push({ change: last, runs: [run] })
    }
  }
  return out
}

/** the changes in the cells typed in here; those of the others are settled in the file's source */
export const nestedChanges = (model: TableModel): NestedChange[] =>
  model.rows
    .flat()
    .filter((cell) => cell.typedRuns)
    .flatMap(({ richParas }) => changesIn(joined(richParas!)).map(({ change }) => change))

/** `model` with the `picked` of its changes settled, as `applyRevisions` settles those of a text */
export function settleNested(
  model: TableModel,
  picked: readonly RevisionRange[],
  mode: 'accept' | 'reject',
  all: boolean,
): TableModel {
  let index = 0
  const cellOf = (cell: TableCell): TableCell => {
    if (!cell.typedRuns) return cell
    const pieces = joined(cell.richParas!)
    const settled = new Map<Piece, Piece[]>()
    for (const { runs } of changesIn(pieces)) {
      const at = index++
      const pick = picked.find(({ nested }) => nested!.index === at)
      if (!pick) continue
      const { kind, author } = pick
      for (const run of runs) {
        const goes =
          mode === 'accept'
            ? kind !== 'ins'
            : kind === 'ins' || (kind === 'both' && (all || run.ins!.author === author))
        const left = mode === 'accept' ? { ...run, ins: undefined } : { ...run, del: undefined }
        settled.set(run, goes ? [] : [left])
      }
    }
    const left = pieces.flatMap((run) => settled.get(run) ?? [run])
    return withParagraphs(cell, parted(left, cell.richParas!.at(-1)!))
  }
  return { ...model, rows: model.rows.map((row) => row.map(cellOf)) }
}
