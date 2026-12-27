// SPDX-License-Identifier: Apache-2.0
// Fields and inline content controls around runs, for the run writer (runsXml): each opening
// and closing piece becomes a run of its own that holds nothing but that markup, so the
// writer's grouping by revision, link and comment needs no knowledge of them.
import { sdtCheckboxIsChecked, syncSdtCheckbox } from '../checkbox-control'
import { convertibleHyperlink, NO_FIELD_RESULT } from '../parse-props'
import type { Run } from '../types'
import { escapeXmlAttr, escapeXmlText } from '../xml-utils'
import type { InlineSdt } from './model'

const fldChar = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`
const instrRun = (instr: string) =>
  `<w:r><w:instrText xml:space="preserve">${escapeXmlText(instr)}</w:instrText></w:r>`
const codeOf = (instrXml: string, flags = '') =>
  `<w:r><w:fldChar w:fldCharType="begin"${flags}/></w:r>${instrXml}${fldChar('separate')}`

const alike = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** a run for the markup around `whole`, in the revision, control, link and comments all of it
 * stands in: one around a part only stands wholly inside, so that accepting a deletion there
 * never takes one end of a field */
function markupAround(whole: Run[]): Run {
  const run: Run = { text: '' }
  for (const key of ['ins', 'del', 'sdt', 'link', 'commentIds'] as const)
    if (whole.every((r) => alike(r[key], whole[0]![key])))
      Object.assign(run, { [key]: whole[0]![key] })
  return run
}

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

const sameField = (a: Run | undefined, b: Run) =>
  a?.zoteroFieldId === b.zoteroFieldId &&
  a?.instrField === b.instrField &&
  a?.refField === b.refField &&
  a?.fldCodeXml === b.fldCodeXml &&
  a?.fldSimple === b.fldSimple

/**
 * Each field that stands in several runs, that keeps its code as it was read (`fldCodeXml`) or
 * that was a w:fldSimple. Its runs touch: text beside a field never comes into its result, where
 * Word's next update would replace it.
 */
function withFieldCodes(input: Run[], instrXml: InstrXml): Run[] {
  const out: Run[] = []
  for (let i = 0; i < input.length; i++) {
    const run = input[i]!
    const { instrField, refField, fldCodeXml, fldSimple, zoteroFieldPart: part } = run
    const kept = fldCodeXml ?? fldSimple
    // a merge or a comparison takes the instruction off a run that is its text from then on
    const other = run.fldBeginXml ?? run.fldXml ?? (instrField ?? refField) === undefined
    let last = i
    if (!other && (run.zoteroFieldId ?? kept) !== undefined)
      while (sameField(input[last + 1], run)) last++
    if (other || (last === i && kept === undefined)) {
      out.push(run)
      continue
    }
    const whole = input.slice(i, last + 1)
    const mark = markupAround(whole)
    const simple = last === i && !part && fldSimple !== undefined
    const flags =
      (run.fldDirty ? ' w:dirty="true"' : '') +
      (fldSimple ?? (run.fldLock ? ' w:fldLock="true"' : ''))
    const instr =
      refField === undefined
        ? instrXml(instrField!, !!mark.del && !mark.del.move)
        : instrRun(run.refInstr ?? ` REF ${refField.replace(/"/g, '')} \\h `)
    const open = simple
      ? `<w:fldSimple w:instr=" ${escapeXmlAttr(instrField!)} "${flags}>`
      : codeIn(mark, fldCodeXml ?? codeOf(instr, flags))
    if (part !== 'inside' && part !== 'end') out.push({ ...mark, markup: open })
    out.push(...whole.flatMap(resultOf))
    if (!/^(?:begin|inside|open)$/.test(input[last]!.zoteroFieldPart ?? ''))
      out.push({ ...mark, markup: simple ? '</w:fldSimple>' : fldChar('end') })
    i = last
  }
  return out
}

function withLinkFields(input: Run[]): Run[] {
  const out: Run[] = []
  for (let i = 0; i < input.length;) {
    const link = input[i]!.link
    const original = link?.field && convertibleHyperlink(link.field)
    if (
      !link?.field ||
      !original ||
      original.href !== link.href ||
      original.tooltip !== link.tooltip
    ) {
      out.push(input[i++]!)
      continue
    }
    const group: Run[] = []
    while (alike(input[i]?.link, link)) group.push({ ...input[i++]!, link: undefined })
    const mark = markupAround(group)
    out.push({ ...mark, markup: codeIn(mark, codeOf(instrRun(link.field))) }, ...group, {
      ...mark,
      markup: fldChar('end'),
    })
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
  // A tracked toggle replaces one glyph inside one control. Two wrappers look like copies.
  if (runs.some((r) => r.sdtCheckboxXml && r.ins)) {
    runs = runs.slice()
    for (let i = 1; i < runs.length; i++) {
      const a = runs[i - 1]!,
        b = runs[i]!
      const pr = a.sdtCheckboxXml
      if (!pr || pr !== b.sdtCheckboxXml || !((a.ins && b.del) || (a.del && b.ins))) continue
      const checked = sdtCheckboxIsChecked(pr, a.ins ? a.text : b.text)
      const sdt = {
        key: -i,
        pr: syncSdtCheckbox(pr, checked),
        text: a.del ? a.text : b.text,
        parent: a.sdt,
      }
      runs[i - 1] = { ...a, sdtCheckboxXml: undefined, sdt }
      runs[i] = { ...b, sdtCheckboxXml: undefined, sdt }
    }
  }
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
