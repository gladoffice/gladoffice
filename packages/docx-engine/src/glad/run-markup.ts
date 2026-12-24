// SPDX-License-Identifier: Apache-2.0
// Fields and inline content controls around runs, for the run writer (runsXml): each opening
// and closing piece becomes a run of its own that holds nothing but that markup, so the
// writer's grouping by revision, link and comment needs no knowledge of them.
import { NO_FIELD_RESULT } from '../parse-props'
import type { Run } from '../types'
import { escapeXmlAttr, escapeXmlText } from '../xml-utils'
import type { InlineSdt } from './model'

const fldChar = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`
const instrRun = (instr: string) =>
  `<w:r><w:instrText xml:space="preserve">${escapeXmlText(instr)}</w:instrText></w:r>`
const codeOf = (instrXml: string, flags = '') =>
  `<w:r><w:fldChar w:fldCharType="begin"${flags}/></w:r>${instrXml}${fldChar('separate')}`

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

/** a run of a field's result without the field; none for a field without a result */
const resultOf = (run: Run): Run[] =>
  run.text === NO_FIELD_RESULT
    ? []
    : [
        {
          ...run,
          instrField: undefined,
          refField: undefined,
          fldDirty: undefined,
          fldLock: undefined,
          fldCodeXml: undefined,
          fldSimple: undefined,
          zoteroFieldId: undefined,
          zoteroFieldPart: undefined,
        },
      ]

/** the instruction runs of a field (generate.ts): a merge field in a rule as a field of its own */
type InstrXml = (instr: string, deleted: boolean) => string

const alike = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const sameField = (a: Run | undefined, b: Run) =>
  a?.zoteroFieldId === b.zoteroFieldId &&
  a?.zoteroFieldPart === b.zoteroFieldPart &&
  a?.instrField === b.instrField &&
  a?.refField === b.refField &&
  a?.fldCodeXml === b.fldCodeXml &&
  a?.fldSimple === b.fldSimple

/**
 * Fields in more than one run, as one from the first to the last, what stands between them in its
 * result; those whose code goes back as it was read (`fldCodeXml`: citations, fields the model
 * does not know); and w:fldSimple fields.
 */
function withFieldCodes(input: Run[], instrXml: InstrXml): Run[] {
  const out: Run[] = []
  for (let i = 0; i < input.length; i++) {
    const run = input[i]!
    const { instrField, refField, fldCodeXml, fldSimple, zoteroFieldPart: part } = run
    const kept = fldCodeXml ?? fldSimple
    let last = i
    if (!part && instrField !== undefined && (run.zoteroFieldId ?? kept) !== undefined)
      while (sameField(input[last + 1], run)) last++
    // what the reader cannot hold in a result: a link or an equation, a deletion, an open field
    const holds = (r: Run) =>
      !r.zoteroFieldPart && !r.math && !r.del === !run.del && alike(r.link, run.link)
    if (!part && run.zoteroFieldId)
      for (let j = last + 1; j < input.length && holds(input[j]!); j++)
        if (sameField(input[j], run)) last = j
    // the first result run of a field that runs on past its paragraph, formatted in part
    const again = part === 'begin' && sameField(input[i - 1], run)
    if ((last === i && kept === undefined) || run.fldBeginXml || run.fldXml) {
      out.push(again ? { ...run, zoteroFieldPart: 'inside' } : run)
      continue
    }
    const simple = last === i && !part && fldSimple !== undefined
    const flags =
      (run.fldDirty ? ' w:dirty="true"' : '') +
      (fldSimple ?? (run.fldLock ? ' w:fldLock="true"' : ''))
    const instr =
      refField === undefined
        ? instrXml(instrField!, !!run.del && !run.del.move)
        : instrRun(run.refInstr ?? ` REF ${refField.replace(/"/g, '')} \\h `)
    const open = simple
      ? `<w:fldSimple w:instr=" ${escapeXmlAttr(instrField!)} "${flags}>`
      : codeIn(run, fldCodeXml ?? codeOf(instr, flags))
    const whole = input.slice(i, last + 1)
    // a begin inside a link, a control or an insertion has its end there too
    const around: Partial<Run> = {}
    for (const key of ['ins', 'sdt', 'link'] as const)
      if (!whole.every((r) => alike(r[key], run[key]))) around[key] = undefined
    if (!again && part !== 'inside' && part !== 'end')
      out.push(markupRun({ ...run, ...around }, open))
    const result = whole.flatMap((r) => (sameField(r, run) ? resultOf(r) : [r]))
    out.push(...withFieldCodes(result, instrXml))
    if (part !== 'begin' && part !== 'inside')
      out.push(
        markupRun({ ...input[last]!, ...around }, simple ? '</w:fldSimple>' : fldChar('end')),
      )
    i = last
  }
  return out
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
      markupRun(group[0]!, codeIn(group[0]!, codeOf(instrRun(instr)))),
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
export function withMarkupRuns(runs: Run[], instrXml: InstrXml): Run[] {
  if (!runs.some((r) => r.sdt || r.instrField !== undefined || r.zoteroFieldId || r.link?.field))
    return runs
  return withControls(withLinkFields(withFieldCodes(runs, instrXml)))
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
