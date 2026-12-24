// SPDX-License-Identifier: Apache-2.0
// Fields and inline content controls around runs, for the run writer (runsXml): each opening
// and closing piece becomes a run of its own that holds nothing but that markup, so the
// writer's grouping by revision, link and comment needs no knowledge of them.
import { NO_FIELD_RESULT } from '../parse-props'
import type { Run } from '../types'
import { escapeXmlAttr, escapeXmlText } from '../xml-utils'
import type { InlineSdt } from './model'

const fldChar = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`
const codeOf = (instr: string) =>
  `${fldChar('begin')}<w:r><w:instrText xml:space="preserve">${escapeXmlText(instr)}</w:instrText></w:r>${fldChar('separate')}`

/** a run of markup alone, standing where `beside` stands: its link, revision, control, comments */
const markupRun = (beside: Run, markup: string): Run => ({
  text: '',
  markup,
  ins: beside.ins,
  del: beside.del,
  sdt: beside.sdt,
  link: beside.link,
  commentIds: beside.commentIds,
})

/** a field's code as the run's own tracked state wants it */
export function codeIn(run: Run, code: string): string {
  const deleted = !!run.del && !run.del.move
  return code.replace(/(<\/?w:)(?:instrText|delInstrText)(?=[\s/>])/g, (_, open: string) =>
    deleted ? `${open}delInstrText` : `${open}instrText`,
  )
}

/**
 * Fields whose code goes back as it was read (`fldCodeXml`: citations, fields the model does
 * not know), and w:fldSimple fields formatted in part, which only a complex field can hold.
 */
function withFieldCodes(input: Run[]): Run[] {
  const same = (a: Run | undefined, b: Run) =>
    !!a &&
    !a.zoteroFieldPart &&
    // the editor gives each field an id; equal neighbours are fields of their own
    a.zoteroFieldId === b.zoteroFieldId &&
    (a.zoteroFieldId ?? a.fldCodeXml ?? a.fldSimple) !== undefined &&
    a.fldCodeXml === b.fldCodeXml &&
    a.fldSimple === b.fldSimple &&
    a.instrField === b.instrField
  return input.flatMap((run, i): Run[] => {
    if (run.instrField === undefined || run.fldBeginXml || run.fldXml) return [run]
    let part = run.zoteroFieldPart
    let simple = false
    const before = input[i - 1]
    // the first result run of a field that runs on past its paragraph, formatted in part
    if (
      part === 'begin' &&
      before?.zoteroFieldPart === 'begin' &&
      before.zoteroFieldId === run.zoteroFieldId &&
      before.fldCodeXml === run.fldCodeXml &&
      before.instrField === run.instrField
    )
      part = 'inside'
    if (!part) {
      const prev = same(before, run)
      const next = same(input[i + 1], run)
      if (run.fldCodeXml === undefined && run.fldSimple === undefined && !prev && !next)
        return [run]
      simple = !prev && !next && run.fldSimple !== undefined
      part = prev ? (next ? 'inside' : 'end') : next ? 'begin' : 'single'
    } else if (run.fldCodeXml === undefined)
      return [part === run.zoteroFieldPart ? run : { ...run, zoteroFieldPart: part }]
    const result: Run = {
      ...run,
      instrField: undefined,
      fldDirty: undefined,
      fldLock: undefined,
      fldCodeXml: undefined,
      fldSimple: undefined,
      zoteroFieldId: undefined,
      zoteroFieldPart: undefined,
    }
    if (simple) {
      const attrs = `${run.fldDirty ? ' w:dirty="true"' : ''}${run.fldSimple}`
      const open = `<w:fldSimple w:instr=" ${escapeXmlAttr(run.instrField)} "${attrs}>`
      return [markupRun(run, open), result, markupRun(run, '</w:fldSimple>')]
    }
    // a field that shows nothing has its result in the code (field-code.ts, hiddenSet)
    const out = run.text === NO_FIELD_RESULT ? [] : [result]
    if (part === 'begin' || part === 'single')
      out.unshift(markupRun(run, codeIn(run, run.fldCodeXml ?? codeOf(` ${run.instrField} `))))
    if (part === 'end' || part === 'single') out.push(markupRun(run, fldChar('end')))
    return out
  })
}

/** links read from a HYPERLINK field, written as one again (a quote cannot stand in its code) */
function withLinkFields(input: Run[]): Run[] {
  const out: Run[] = []
  for (let i = 0; i < input.length;) {
    const link = input[i]!.link
    if (!link?.field || `${link.href}${link.tooltip ?? ''}`.includes('"')) {
      out.push(input[i++]!)
      continue
    }
    const group: Run[] = []
    while (input[i]?.link?.field && input[i]!.link!.href === link.href)
      group.push({ ...input[i++]!, link: undefined })
    const instr = ` HYPERLINK "${link.href}"${link.tooltip ? ` \\o "${link.tooltip}"` : ''} `
    out.push(
      markupRun(group[0]!, codeIn(group[0]!, codeOf(instr))),
      ...group,
      markupRun(group.at(-1)!, fldChar('end')),
    )
  }
  return out
}

/** the run's content controls, outermost first */
function sdtChain(run: Run): InlineSdt[] {
  const chain: InlineSdt[] = []
  for (let sdt = run.sdt; sdt; sdt = sdt.parent) chain.unshift(sdt)
  return chain
}

/**
 * Inline content controls. One only part of whose text is a tracked change goes around the
 * change, as Word writes it; one wholly inside a change stays inside it.
 */
function withControls(runs: Run[]): Run[] {
  const text = new Map<number, string>()
  for (const run of runs)
    for (const sdt of sdtChain(run)) text.set(sdt.key, (text.get(sdt.key) ?? '') + run.text)
  const written = new Set<number>()
  const open = (sdt: InlineSdt) => {
    let pr = sdt.pr
    // typed text is no longer the placeholder; a control in two pieces keeps its id on the first
    if (text.get(sdt.key) !== sdt.text) pr = pr.replace(/<w:showingPlcHdr\b[^>]*\/>/g, '')
    if (written.has(sdt.key)) pr = pr.replace(/<w:id\b[^>]*\/>/g, '')
    written.add(sdt.key)
    return `<w:sdt>${pr}${sdt.endPr ?? ''}<w:sdtContent>`
  }
  const revision = (r: Run) => JSON.stringify([r.ins ?? null, r.del ?? null])
  const at = (part: Run[], depth: number): Run[] => {
    const out: Run[] = []
    for (let i = 0; i < part.length;) {
      const sdt = sdtChain(part[i]!)[depth]
      if (!sdt) {
        out.push(part[i++]!)
        continue
      }
      const start = i
      while (i < part.length && sdtChain(part[i]!)[depth]?.key === sdt.key) i++
      const held = part.slice(start, i)
      const { ins, del } = held[0]!
      const around = held.every((r) => revision(r) === revision(held[0]!)) ? { ins, del } : {}
      out.push({ text: '', markup: open(sdt), ...around }, ...at(held, depth + 1), {
        text: '',
        markup: '</w:sdtContent></w:sdt>',
        ...around,
      })
    }
    return out
  }
  return at(runs, 0)
}

/** the runs with the markup around them as runs of their own (`Run.markup`) */
export function withMarkupRuns(runs: Run[]): Run[] {
  if (!runs.some((r) => r.sdt || r.instrField !== undefined || r.link?.field)) return runs
  return withControls(withLinkFields(withFieldCodes(runs)))
}

/**
 * The runs with `ends`, a caption paragraph's bookmark ends: after its label and number (its
 * first visible SEQ field), as Word's own caption bookmarks, so that a REF field shows those;
 * at the end of any other paragraph.
 */
export function withBookmarkEnds(runs: Run[], ends: string): Run[] {
  if (!ends) return runs
  let last = runs.findIndex((r) => /^\s*SEQ\b(?!.*\\h\b)/i.test(r.instrField ?? ''))
  if (last < 0) return [...runs, { text: '', markup: ends }]
  while (runs[last + 1] && runs[last + 1]!.instrField === runs[last]!.instrField) last++
  const { ins, del, sdt, link } = runs[last]!
  return [
    ...runs.slice(0, last + 1),
    { text: '', markup: ends, ins, del, sdt, link },
    ...runs.slice(last + 1),
  ]
}
