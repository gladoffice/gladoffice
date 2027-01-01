// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  RUN_GROUP_FIELD_RE,
  firstElement,
  ownUnits,
  withKeptUnits,
  mergePPrFormat,
  mergeRPrModel,
  parseLazyMediaUrl,
  resolvePropChangeXml,
  setMarkRevisions,
  setPPrChange,
  stripPPrChange,
  withPPrChild,
  symbolGlyph,
  symbolPuaChar,
  type Block,
  type GeneratedBlock,
  type InlineSdt,
  type NewImage,
  type ParaFormat,
  type RevisionInfo,
  type Run,
  type SdtShell,
  type TableParagraph,
} from '@gladoffice/docx-engine'
import { symbolFontCovers } from '../../font-check'
import { ownOutlineLevel } from '../headings'
import { parseRunBorderAttr } from '../run-border'
import { parseTextOutlineAttr } from '../text-outline'
import { parseGlowAttr, parseTextEffectAttr } from '../text-effects'
import type { PmMark, PmNode } from '../convert'
import { FLAG_MARKS } from '../revision-fields'
import { withBoxXml } from './box-xml'
import { runMarks, WRAPPER_MARKS } from './to-pm-inline'
import { keptKey, keptLink, keptRun } from './run-kept'
import { indentSame, normalizedFormat } from './signatures'
import { unitsFormat } from '../para-units'

/** what a list item with an outline level of its own is written with: 10 for body text */
const itemOutline = (level: unknown): { outlineOnly?: true; level?: number } =>
  typeof level === 'number' ? { outlineOnly: true, level: level || 10 } : {}

/** the tracked change of a format with the characters and lines the old one had */
function withOldUnits(change: string, { format, rawPPr }: Block): string {
  const { old = {}, ...rest } = JSON.parse(change) as { old?: Record<string, unknown> }
  const was = (old.format ?? old) as Record<string, unknown>
  const units = withKeptUnits({ ...was, ...unitsFormat(was) }, ownUnits(format, rawPPr))
  return JSON.stringify({ ...rest, old: old.format ? { ...old, format: units } : units })
}

/**
 * High-fidelity pPr passthrough for in-place paragraph edits: text-only edits
 * reuse the original <w:pPr> bytes verbatim; format edits merge the six
 * format-model children into it (everything else keeps its bytes). On a structure
 * change (type / style / list) the writer replaces what names the structure.
 */
export function applyRawPPr(generated: GeneratedBlock, original: Block): void {
  // the reader gives a list item no level
  const level =
    original.type === 'listItem'
      ? itemOutline(ownOutlineLevel(original.rawPPr)?.outlineLevel).level
      : original.level
  const structureSame =
    original.type === generated.type &&
    (level ?? null) === (generated.level ?? null) &&
    (original.styleId ?? null) === (generated.styleId ?? null) &&
    JSON.stringify(original.list ?? null) === JSON.stringify(generated.list ?? null)
  if (original.rawPPr === undefined) {
    // a pPr-less paragraph laid out with the Normal style's character-unit
    // indents: an indent edit must also write their cancel attributes
    // (w:firstLineChars="0"…), which only mergePPrFormat knows how to do —
    // the generator's plain rebuild would let the style indent win on reload
    const chars = original.format?.charIndents && !indentSame(original.format, generated.format)
    // the same for the style's line spacing (w:beforeLines…) against an edit in points
    const lines =
      original.format?.linesInForce &&
      (original.format.spaceBefore !== generated.format?.spaceBefore ||
        original.format.spaceAfter !== generated.format?.spaceAfter)
    if ((!chars && !lines) || !structureSame || generated.type !== 'paragraph') return
    let built = mergePPrFormat('', generated.format, original.format)
    if (generated.pPrChange) built = setPPrChange(built, generated.pPrChange)
    generated.rawPPr = withMarks(built, generated)
    return
  }
  const formatSame = sameFormat(original.format, generated.format)
  // the old style's direction, characters and lines do not come along
  const was = structureSame
    ? original.format
    : { ...ownUnits(original.format, original.rawPPr), bidiInherited: undefined }
  let rawPPr =
    formatSame && (structureSame || !original.format?.bidiInherited)
      ? original.rawPPr
      : mergePPrFormat(
          original.rawPPr,
          { ...unmodelledFormat(was, generated.format), ...generated.format },
          was,
        )
  const now = generated.format
  if (!now?.tabStops && was?.tabStops?.some(({ rel, inherited }) => !rel && !inherited))
    rawPPr = withPPrChild(rawPPr, 'w:tabs', null)
  if (was?.dropCap && !now?.dropCap && !now?.frame) rawPPr = withPPrChild(rawPPr, 'w:framePr', null)
  if (!structureSame) generated.restyled = true
  // Strip pPrChange when the user accepted/rejected it (pPrChange: null in generated block)
  if (generated.pPrChange === null && original.pPrChangeInfo !== undefined) {
    rawPPr = stripPPrChange(rawPPr)
  } else if (
    generated.pPrChange &&
    // the file's own record keeps its bytes
    generated.pPrChange !== JSON.stringify(original.pPrChangeInfo)
  ) {
    rawPPr = setPPrChange(rawPPr, withOldUnits(generated.pPrChange, original))
  }
  generated.rawPPr = withMarks(rawPPr, generated)
}

/** a split twin has the settings and the mark's look of its source, but pPrChange and the section's
 *  end belong to the anchored original alone, and body text begun after a heading has a plain mark */
export function applyTwinPPr(generated: GeneratedBlock, original: Block): void {
  delete generated.pPrChange
  let rawPPr = stripPPrChange(original.rawPPr ?? '')
  const isBody = original.type === 'heading' && generated.type === 'paragraph'
  for (const tag of ['w:sectPr', ...(isBody ? ['w:rPr'] : [])])
    rawPPr = rawPPr.replace(firstElement(rawPPr, tag), '')
  if (rawPPr) applyRawPPr(generated, { ...original, rawPPr })
}

const sameFormat = (a: ParaFormat | undefined, b: ParaFormat | undefined): boolean =>
  JSON.stringify(normalizedFormat(a)) === JSON.stringify(normalizedFormat(b))

type OldProps = NonNullable<NonNullable<Block['pPrChangeInfo']>['old']>

/** the old properties a file's w:pPrChange gives, as those of a paragraph */
function oldProps({ type, level, outlineOnly, styleId, kind, numId, ilvl, ...format }: OldProps) {
  const list = numId ? { kind: kind ?? 'bullet', numId, ilvl: ilvl ?? 0 } : undefined
  const heading = { isHeading: type === 'docHeading', level, outlineOnly }
  return { ...heading, styleId, list, format: format as ParaFormat }
}

/** the opened paragraph as it is once the tracked format change it was opened with is rejected */
export function asRejected(original: Block): Block {
  const { rawPPr, pPrChangeInfo } = original
  if (!rawPPr || !pPrChangeInfo) return original
  const { isHeading, ...old } = oldProps(pPrChangeInfo.old ?? {})
  return {
    ...original,
    ...old,
    type: old.list ? 'listItem' : isHeading ? 'heading' : 'paragraph',
    rawPPr: resolvePropChangeXml(rawPPr, 'w:pPrChange', 'reject'),
    pPrChangeInfo: undefined,
  }
}

/** the same of a cell paragraph, with what the editor has a field for */
export function cellAsRejected(original: TableParagraph): TableParagraph {
  if (!original.pPrChange) return original
  const { styleId, list, format } = oldProps(JSON.parse(original.pPrChange).old ?? {})
  // but the direction of the style: left and right turn with it (cellPPr)
  for (const key of UNMODELLED_FORMAT) if (key !== 'bidiInherited') delete format[key]
  return { ...format, styleId, list, runs: original.runs }
}

/** `rawPPr` with the tracked changes the editor holds for the paragraph's mark */
function withMarks(rawPPr: string, { paraMarkIns, paraMarkDel }: GeneratedBlock): string {
  const read = (json: string | null | undefined): RevisionInfo | null =>
    json ? (JSON.parse(json) as RevisionInfo) : null
  return setMarkRevisions(rawPPr, { ins: read(paraMarkIns), del: read(paraMarkDel) })
}

/** paragraph settings the editor shows or ignores but never sets */
const UNMODELLED_FORMAT = [
  'bidiInherited',
  'snapToGrid',
  'adjustRightInd',
  'suppressAutoHyphens',
  'mirrorIndents',
  'collapsed',
  'autoSpaceDE',
  'autoSpaceDN',
  'wordWrapDirect',
  'overflowPunctDirect',
  'kinsoku',
  'topLinePunct',
  'textAlignment',
] as const satisfies ReadonlyArray<keyof ParaFormat>

/** The original's settings the editor never sets: mergePPrFormat reads a missing one as reset by the user. */
function unmodelledFormat(
  original: ParaFormat | undefined,
  edited: ParaFormat | undefined,
): Partial<ParaFormat> {
  if (!original) return {}
  const kept: Array<keyof ParaFormat> = [...UNMODELLED_FORMAT]
  if (original.shadingFill === edited?.shadingFill) kept.push('shadingPattern')
  return Object.fromEntries(
    kept.flatMap((key) => (original[key] === undefined ? [] : [[key, original[key]]])),
  )
}

const PAGINATION_FLAG_KEYS = [
  'keepNext',
  'keepLines',
  'widowControl',
  'suppressLineNumbers',
] as const

export function nodeFormat(node: PmNode): ParaFormat | undefined {
  const format: ParaFormat = {}
  if (node.attrs?.align) format.align = node.attrs.align as ParaFormat['align']
  // 0 kept: w:line="1" (auto) rounds to spacing 0, and losing it marks the paragraph edited
  if (node.attrs?.lineSpacing != null) format.lineSpacing = Number(node.attrs.lineSpacing)
  if (node.attrs?.lineRule) format.lineRule = node.attrs.lineRule as ParaFormat['lineRule']
  // 0 kept: w:line="0" (at least 0) is a value of its own; losing it marks the
  // paragraph edited, so it would be regenerated by every save
  if (node.attrs?.lineRawTwips != null) format.lineRawTwips = Number(node.attrs.lineRawTwips)
  // 0 kept: an explicit w:left="0" overrides a numbering-level indent
  if (node.attrs?.indentLeft != null) format.indentLeft = Number(node.attrs.indentLeft)
  if (node.attrs?.indentRight != null) format.indentRight = Number(node.attrs.indentRight)
  if (node.attrs?.indentFirstLine != null)
    format.indentFirstLine = Number(node.attrs.indentFirstLine)
  if (node.attrs?.spaceBefore != null) format.spaceBefore = Number(node.attrs.spaceBefore)
  if (node.attrs?.spaceAfter != null) format.spaceAfter = Number(node.attrs.spaceAfter)
  if (node.attrs?.paraUnits) Object.assign(format, unitsFormat(node.attrs))
  if (node.attrs?.spaceBeforeAuto != null)
    format.spaceBeforeAuto = node.attrs.spaceBeforeAuto as boolean
  if (node.attrs?.spaceAfterAuto != null)
    format.spaceAfterAuto = node.attrs.spaceAfterAuto as boolean
  if (node.attrs?.contextualSpacing != null)
    format.contextualSpacing = node.attrs.contextualSpacing as boolean
  for (const key of PAGINATION_FLAG_KEYS)
    if (node.attrs?.[key] != null) format[key] = node.attrs[key] as boolean
  if (node.attrs?.pageBreakBefore) format.pageBreakBefore = true
  if (node.attrs?.bidi) format.bidi = true
  if (node.attrs?.autoSpace != null) format.autoSpace = node.attrs.autoSpace as boolean
  if (node.attrs?.wordWrap != null) format.wordWrap = node.attrs.wordWrap as boolean
  if (node.attrs?.overflowPunct != null) {
    format.overflowPunct = node.attrs.overflowPunct as boolean
  }
  if (node.attrs?.eaLang) format.eastAsiaLang = String(node.attrs.eaLang)
  if (node.attrs?.shadingFill) format.shadingFill = String(node.attrs.shadingFill)
  if (node.attrs?.borders) format.borders = String(node.attrs.borders)
  if (node.attrs?.borderLines) {
    try {
      const parsed = JSON.parse(String(node.attrs.borderLines))
      if (parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0) {
        format.borderLines = parsed
      }
    } catch {
      /* ignore malformed */
    }
  }
  if (node.attrs?.tabStops) {
    try {
      const parsed = JSON.parse(String(node.attrs.tabStops))
      if (Array.isArray(parsed) && parsed.length > 0) format.tabStops = parsed
    } catch {
      /* ignore malformed */
    }
  }
  if (node.attrs?.dropCap) {
    try {
      const parsed = JSON.parse(String(node.attrs.dropCap))
      if (parsed && typeof parsed === 'object') format.dropCap = parsed
    } catch {
      /* ignore malformed */
    }
  }
  if (node.attrs?.frame) {
    try {
      const parsed = JSON.parse(String(node.attrs.frame))
      if (parsed && typeof parsed === 'object') format.frame = parsed
    } catch {
      /* ignore malformed */
    }
  }
  if (node.attrs?.textDirection) {
    const dir = String(node.attrs.textDirection)
    if (dir === 'tbRl' || dir === 'tbRlV' || dir === 'btLr') format.textDirection = dir
  }
  if (node.attrs?.emptyRunSize) format.emptyRunSizeHalfPoints = Number(node.attrs.emptyRunSize)
  if (node.attrs?.emptyRunFont) format.emptyRunFontFamily = String(node.attrs.emptyRunFont)
  if (node.attrs?.markSize) format.markSizeHalfPoints = Number(node.attrs.markSize)
  return Object.keys(format).length > 0 ? format : undefined
}

export function pmNodeToGeneratedBlock(node: PmNode): GeneratedBlock {
  const runs = inlineToRuns(node.content ?? [])
  const format = nodeFormat(node)
  const bookmarks = nodeBookmarks(node, 'bookmarks')
  const hiddenBookmarks = nodeBookmarks(node, 'hiddenBookmarks')
  const commentStarts = nodeBookmarks(node, 'commentStarts')
  const commentEnds = nodeBookmarks(node, 'commentEnds')
  const sdtShell = nodeShell(node)
  const marks = {
    paraMarkIns: (node.attrs?.paraMarkIns as string | null | undefined) ?? null,
    paraMarkDel: (node.attrs?.paraMarkDel as string | null | undefined) ?? null,
  }
  if (node.type === 'docHeading') {
    const pPrChange = node.attrs?.pPrChange as string | null | undefined
    return {
      type: 'heading',
      level: Number(node.attrs?.level) || 1,
      ...(node.attrs?.outlineOnly ? { outlineOnly: true } : {}),
      styleId: (node.attrs?.styleId as string) ?? undefined,
      format,
      bookmarks,
      hiddenBookmarks,
      commentStarts,
      commentEnds,
      runs,
      ...(sdtShell ? { sdtShell } : {}),
      ...(pPrChange !== undefined ? { pPrChange: pPrChange ?? null } : {}),
      ...marks,
    }
  }
  if (node.type === 'docListItem') {
    const numId = node.attrs?.numId as string | null
    if (numId) {
      const pPrChange = node.attrs?.pPrChange as string | null | undefined
      return {
        type: 'listItem',
        styleId: (node.attrs?.styleId as string) ?? undefined,
        list: {
          kind: (node.attrs?.kind as 'bullet' | 'ordered') ?? 'bullet',
          numId,
          ilvl: Number(node.attrs?.ilvl) || 0,
        },
        ...itemOutline(node.attrs?.outlineLevel),
        format,
        bookmarks,
        hiddenBookmarks,
        commentStarts,
        commentEnds,
        runs,
        ...(sdtShell ? { sdtShell } : {}),
        ...(pPrChange !== undefined ? { pPrChange: pPrChange ?? null } : {}),
        ...marks,
      }
    }
    // list item without a docx numbering id degrades to a plain paragraph with marker
    return {
      type: 'paragraph',
      format,
      bookmarks,
      hiddenBookmarks,
      commentStarts,
      commentEnds,
      runs: [{ text: '• ' }, ...runs],
      ...(sdtShell ? { sdtShell } : {}),
    }
  }
  // pPrChange: propagate to GeneratedBlock so applyRawPPr can strip it when accepted
  const pPrChange = node.attrs?.pPrChange as string | null | undefined
  return {
    type: 'paragraph',
    styleId: (node.attrs?.styleId as string) ?? undefined,
    ...(node.attrs?.styleId && node.attrs.styleId === node.attrs.unnumberedStyle
      ? { numberingOff: true }
      : {}),
    format,
    bookmarks,
    hiddenBookmarks,
    commentStarts,
    commentEnds,
    runs,
    ...(sdtShell ? { sdtShell } : {}),
    // carry pPrChange through: null means "user accepted/rejected, strip from rawPPr"
    ...(pPrChange !== undefined ? { pPrChange: pPrChange ?? null } : {}),
    ...marks,
  }
}

/** the content control shell (serialized as JSON) of a paragraph, heading or list item */
export function nodeShell(node: PmNode): SdtShell | undefined {
  if (!node.attrs?.sdtShell) return undefined
  try {
    const parsed = JSON.parse(String(node.attrs.sdtShell))
    return parsed && typeof parsed === 'object' ? parsed : undefined
  } catch {
    return undefined
  }
}

export function nodeBookmarks(
  node: PmNode,
  attr: 'bookmarks' | 'hiddenBookmarks' | 'commentStarts' | 'commentEnds',
): string[] | undefined {
  const value = node.attrs?.[attr] as string[] | null | undefined
  return Array.isArray(value) && value.length > 0 ? value : undefined
}

/** An empty run with what stands around an atom: link, tracked change, comment, content control. */
const wrappersOf = (node: PmNode): Run =>
  runFromMarks(
    '',
    (node.marks ?? []).filter((m) => WRAPPER_MARKS.has(m.type)),
  )

const RUN_OPENING =
  /(<w:r(?:\s[^>]*)?>)(\s*<w:rPr\/>|\s*<w:rPr>[^]*?<\/w:rPr>(?!\s*<\/w:rPrChange>))?/g

/** The code of a field without a result in the format its node has been given: its runs that looked
 *  like its first one, whose format Word gives to the result. */
function reformattedCode({ attrs, marks = [] }: PmNode): Pick<Run, 'fldXml'> {
  const { fldXml, fldFormat } = keptRun(attrs)
  if (!fldXml || !fldFormat) return {}
  const rPrOf = (format: PmMark[]) => {
    const run = runFromMarks(
      '',
      format.filter(({ type }) => !WRAPPER_MARKS.has(type)),
    )
    return mergeRPrModel(run.rawRPr ?? '', run, false)
  }
  const now = rPrOf(marks)
  if (now === rPrOf(runMarks({ text: '', ...fldFormat }))) return {}
  let first: string | undefined
  return {
    fldXml: fldXml.replace(RUN_OPENING, (all, open: string, rPr = '') => {
      // each record of a tracked change has an id of its own
      const look = (rPr as string).replace(/(<w:rPrChange\b)[^>]*/g, '$1')
      first ??= look
      return look === first ? open + now : all
    }),
  }
}

export function inlineToRuns(content: PmNode[]): Run[] {
  const runs: Run[] = []
  let active: string[] = []
  const change = (names: string[]) => {
    for (const name of active)
      if (!names.includes(name))
        runs.push({ text: '', xeTerm: '', rangeMark: { name, bookmark: true, end: true } })
    for (const name of names)
      if (!active.includes(name))
        runs.push({ text: '', xeTerm: '', rangeMark: { name, bookmark: true } })
    active = names
  }
  for (const node of withBoxXml(content)) {
    const names = node.marks?.find((m) => m.type === 'bookmark')?.attrs?.names as
      string[] | undefined
    if (active.length || names) change(names ?? [])
    if (node.type === 'hardBreak') {
      // a soft line end is one space with the space before it
      if (node.attrs?.softBreak && runs.at(-1)?.text.endsWith(' ')) continue
      const ch = node.attrs?.pageBreak
        ? '\f'
        : node.attrs?.colBreak
          ? '\v'
          : node.attrs?.wrapBreak
            ? '\u001e'
            : node.attrs?.softBreak
              ? ' '
              : '\n'
      // a break without marks came from a plain run (Word writes <w:r><w:br/></w:r>):
      // it stays plain rather than joining a styled run before it; mergeRuns below
      // joins it to plain neighbours
      runs.push(node.marks?.length ? runFromMarks(ch, node.marks) : { text: ch })
      continue
    }
    if (node.type === 'docNoteRef') {
      const kept = keptRun(node.attrs)
      runs.push({
        ...wrappersOf(node),
        ...kept,
        text: node.attrs?.label != null ? String(node.attrs.label) : String(node.attrs?.num ?? 1),
        noteRef: {
          ...kept.noteRef,
          kind: (node.attrs?.kind as 'footnote' | 'endnote') ?? 'footnote',
          id: String(node.attrs?.id ?? ''),
          ...(node.attrs?.mark != null ? { customMark: String(node.attrs.mark) } : {}),
          ...(node.attrs?.hidden ? { hidden: true } : {}),
        },
      })
      continue
    }
    if (node.type === 'docEqLayout') {
      const eqLayout = node.attrs?.layout as Run['eqLayout'] | null
      const kept = keptRun(node.attrs)
      if (eqLayout || kept.mathTypeFieldXml !== undefined)
        runs.push({
          ...wrappersOf(node),
          ...kept,
          text: String(node.attrs?.base),
          ...(eqLayout ? { eqLayout } : {}),
        })
      continue
    }
    if (node.type === 'docXeMark') {
      const { term, switches } = node.attrs ?? {}
      const xeSwitches = switches ? { xeSwitches: String(switches) } : {}
      runs.push({
        ...wrappersOf(node),
        xeTerm: String(term ?? ''),
        ...xeSwitches,
        ...keptRun(node.attrs),
        ...reformattedCode(node),
      })
      continue
    }
    if (node.type === 'docInlineMath') {
      const omml = String(node.attrs?.omml ?? '')
      if (omml)
        runs.push({
          ...wrappersOf(node),
          text: String(node.attrs?.text ?? ''),
          math: { ...keptRun(node.attrs).math, omml },
        })
      continue
    }
    if (node.type === 'docRuby') {
      const base = String(node.attrs?.base ?? '')
      const xml = String(node.attrs?.xml ?? '')
      if (base) {
        runs.push({
          ...wrappersOf(node),
          text: base,
          ...(xml ? { ruby: { rt: String(node.attrs?.rt ?? ''), xml } } : {}),
        })
      }
      continue
    }
    if (node.type === 'docInlineImage') {
      const dataUrl = String(node.attrs?.dataUrl ?? '')
      const xml = String(node.attrs?.xml ?? '')
      const rule = node.attrs?.rule as NonNullable<Run['image']>['rule'] | null | undefined
      const lazy = xml ? null : parseLazyMediaUrl(dataUrl)
      const data = xml || lazy ? null : /^data:(image\/(?:png|jpeg|gif));base64,(.+)$/.exec(dataUrl)
      const widthPx = Number(node.attrs?.widthPx)
      const heightPx = Number(node.attrs?.heightPx)
      const replace = node.attrs?.replace as { base64: string; mime: NewImage['mime'] } | null
      const newImage: NewImage | undefined = replace
        ? { ...replace, widthPx, heightPx }
        : !xml && widthPx > 0 && heightPx > 0
          ? lazy
            ? { sourcePart: lazy.partPath, base64: '', mime: 'image/png', widthPx, heightPx }
            : data
              ? { base64: data[2], mime: data[1] as NewImage['mime'], widthPx, heightPx }
              : undefined
          : undefined
      // without a picture or rule: a drawing the editor carries unseen (still saved)
      if (xml || newImage) {
        runs.push({
          ...wrappersOf(node),
          ...(node.attrs?.rawRPr ? { rawRPr: String(node.attrs.rawRPr) } : {}),
          image: {
            dataUrl,
            xml,
            ...(newImage ? { newImage } : {}),
            ...(node.attrs?.retarget ? { retarget: node.attrs.retarget as Run[] } : {}),
            ...(rule ? { rule } : {}),
            ...(node.attrs?.widthPx ? { widthPx: Number(node.attrs.widthPx) } : {}),
            ...(node.attrs?.heightPx ? { heightPx: Number(node.attrs.heightPx) } : {}),
            ...(node.attrs?.rotDeg ? { rotDeg: Number(node.attrs.rotDeg) } : {}),
            ...(node.attrs?.flipH ? { flipH: true } : {}),
            ...(node.attrs?.flipV ? { flipV: true } : {}),
          },
        })
      }
      continue
    }
    if (node.type !== 'text' || !node.text) continue
    runs.push(...symRuns(runFromMarks(node.text, node.marks ?? []), node.marks))
  }
  if (active.length) change([])
  return mergeRuns(runs)
}

/** an installed symbol font draws the w:sym glyph itself (the exact Word shape), so the
 *  editor text is the private-use code the font's cmap indexes; the Unicode stand-in is
 *  for machines without the font. Display only: runFromMarks turns it back. */
export function symDisplayText(run: Run): string {
  if (!run.sym || run.sdtCheckboxXml) return run.text
  const pua = symbolPuaChar(run.sym.char)
  return pua && run.text !== pua && symbolFontCovers(run.sym.font, pua) ? pua : run.text
}

/** a w:sym run is one glyph; text edited or merged under its mark goes back as plain runs */
function symRuns(run: Run, marks?: PmMark[]): Run[] {
  if (!run.sym) return [run]
  // The box state can spell Symbol F0D6 as 00D6. A toggle changes that character.
  const glyph = run.sdtCheckboxXml
    ? marks?.find((m) => m.type === 'docSym')?.attrs?.boxGlyph
    : symbolGlyph(run.sym.font, run.sym.char)
  if (run.text === glyph) return [run]
  const { sym, ...plain } = run
  return [...run.text].map((ch) => ({ ...plain, text: ch, ...(ch === glyph ? { sym } : {}) }))
}

/** what stands in the w:rPr of text with a recorded format (formatSnapshot) */
export function formatXml(format: Record<string, unknown>): string {
  const flags = FLAG_MARKS.filter((flag) => format[flag]).map((type) => ({ type }))
  const run = runFromMarks('', [...flags, { type: 'docTextStyle', attrs: format }])
  return mergeRPrModel(run.rawRPr ?? '', run, false).replace(/^<w:rPr[^>]*>|<\/w:rPr>$/g, '')
}

function runFromMarks(text: string, marks: PmMark[]): Run {
  const run: Run = { text }
  for (const mark of marks) {
    if (mark.type === 'bold') run.bold = true
    else if (mark.type === 'italic') run.italic = true
    else if (mark.type === 'underline') run.underline = true
    else if (mark.type === 'strike') run.strike = true
    else if (mark.type === 'link') {
      run.link = {
        href: String(mark.attrs?.href ?? ''),
        rId: (mark.attrs?.rId as string) ?? undefined,
        tooltip: (mark.attrs?.tooltip as string) ?? undefined,
        ...(mark.attrs?.plain ? { plain: true } : {}),
        ...(mark.attrs?.field ? { field: String(mark.attrs.field) } : {}),
        ...keptLink(mark.attrs),
      }
    } else if (mark.type === 'refField') {
      Object.assign(run, keptRun(mark.attrs))
      run.refField = String(mark.attrs?.name ?? '')
      if (mark.attrs?.instr) run.refInstr = String(mark.attrs.instr)
      if (mark.attrs?.dirty === true) run.fldDirty = true
      if (mark.attrs?.fieldId) run.zoteroFieldId = Number(mark.attrs.fieldId)
    } else if (mark.type === 'docPtab') {
      const xml = String(mark.attrs?.xml ?? '')
      if (xml) run.ptab = xml
    } else if (mark.type === 'docSym') {
      run.sym = { font: String(mark.attrs?.font ?? ''), char: String(mark.attrs?.char ?? '') }
      if (!mark.attrs?.boxGlyph && run.text === symbolPuaChar(run.sym.char))
        run.text = symbolGlyph(run.sym.font, run.sym.char) ?? run.text
    } else if (mark.type === 'instrField') {
      Object.assign(run, keptRun(mark.attrs))
      run.instrField = String(mark.attrs?.instr ?? '')
      if (mark.attrs?.beginXml) run.fldBeginXml = String(mark.attrs.beginXml)
      if (mark.attrs?.dirty === true) run.fldDirty = true
      if (mark.attrs?.code) run.fldCodeXml = String(mark.attrs.code)
      if (typeof mark.attrs?.simple === 'string') run.fldSimple = mark.attrs.simple
      // a kept field whose result runs on past its paragraph (its end stays where it is)
      if (mark.attrs?.fieldPart === 'open') run.zoteroFieldPart = 'open'
      const fieldId = Number(mark.attrs?.fieldId)
      if (Number.isSafeInteger(fieldId) && fieldId > 0) run.zoteroFieldId = fieldId
      if (RUN_GROUP_FIELD_RE.test(run.instrField)) {
        const fieldPart = mark.attrs?.fieldPart
        if (
          fieldPart === 'single' ||
          fieldPart === 'begin' ||
          fieldPart === 'inside' ||
          fieldPart === 'end'
        ) {
          run.zoteroFieldPart = fieldPart
        }
      }
    } else if (mark.type === 'ctrlCheckbox') {
      run.sdtCheckboxXml = String(mark.attrs?.sdtPr ?? '')
    } else if (mark.type === 'inlineSdt') {
      const endPr = mark.attrs?.endPr
      const parent = mark.attrs?.parent as InlineSdt | null | undefined
      run.sdt = {
        key: Number(mark.attrs?.key ?? 0),
        pr: String(mark.attrs?.pr ?? ''),
        ...(typeof endPr === 'string' ? { endPr } : {}),
        text: String(mark.attrs?.text ?? ''),
        ...(parent ? { parent } : {}),
      }
    } else if (mark.type === 'comment') {
      const ids = String(mark.attrs?.ids ?? '')
        .split(' ')
        .filter(Boolean)
      if (ids.length > 0) run.commentIds = ids
    } else if (mark.type === 'ins' || mark.type === 'del') {
      const info: NonNullable<Run['ins']> = { author: String(mark.attrs?.author ?? '') }
      if (mark.attrs?.date) info.date = String(mark.attrs.date)
      if (mark.attrs?.dateUtc) info.dateUtc = String(mark.attrs.dateUtc)
      if (mark.attrs?.id) info.id = String(mark.attrs.id)
      if (typeof mark.attrs?.move === 'string') info.move = mark.attrs.move
      if (mark.type === 'ins') run.ins = info
      else run.del = info
    } else if (mark.type === 'docTextStyle') {
      if (mark.attrs?.color) run.color = String(mark.attrs.color)
      if (mark.attrs?.sizeHalfPoints) run.sizeHalfPoints = Number(mark.attrs.sizeHalfPoints)
      if (mark.attrs?.font) run.font = String(mark.attrs.font)
      if (mark.attrs?.fontAscii) run.fontAscii = String(mark.attrs.fontAscii)
      if (mark.attrs?.eastAsiaFont) run.eastAsiaFont = String(mark.attrs.eastAsiaFont)
      if (mark.attrs?.csFont) run.csFont = String(mark.attrs.csFont)
      if (mark.attrs?.charSpacingTwips != null)
        run.charSpacingTwips = Number(mark.attrs.charSpacingTwips)
      if (mark.attrs?.charScalePct) run.charScalePct = Number(mark.attrs.charScalePct)
      if (mark.attrs?.kernHalfPoints != null) run.kernHalfPoints = Number(mark.attrs.kernHalfPoints)
      if (mark.attrs?.highlight) run.highlight = String(mark.attrs.highlight)
      if (mark.attrs?.shading) run.shading = String(mark.attrs.shading)
      if (mark.attrs?.textOutline) {
        const outline = parseTextOutlineAttr(String(mark.attrs.textOutline))
        if (outline) run.textOutline = outline
      }
      const effect = parseTextEffectAttr(mark.attrs?.textEffect)
      if (effect) run.textEffect = effect
      if (mark.attrs?.dstrike != null) run.dstrike = Boolean(mark.attrs.dstrike)
      if (mark.attrs?.glow) {
        const glow = parseGlowAttr(String(mark.attrs.glow))
        if (glow) run.glow = glow
      }
      if (mark.attrs?.positionHalfPoints)
        run.positionHalfPoints = Number(mark.attrs.positionHalfPoints)
      if (mark.attrs?.bdr) {
        const bdr = parseRunBorderAttr(String(mark.attrs.bdr))
        if (bdr) run.bdr = bdr
      }
      if (mark.attrs?.vertAlign === 'superscript' || mark.attrs?.vertAlign === 'subscript') {
        run.vertAlign = mark.attrs.vertAlign
      }
      if (mark.attrs?.em) run.em = mark.attrs.em as NonNullable<Run['em']>
      if (mark.attrs?.cs) run.cs = true
      if (mark.attrs?.vanish) run.vanish = true
      if (mark.attrs?.vanishOwn != null) run.vanishOwn = Boolean(mark.attrs.vanishOwn)
      if (mark.attrs?.caps) run.caps = mark.attrs.caps as Run['caps']
      if (mark.attrs?.eaLang) run.eastAsiaLang = String(mark.attrs.eaLang)
      if (mark.attrs?.rtl != null) run.rtl = Boolean(mark.attrs.rtl)
      if (mark.attrs?.styleId) run.styleId = String(mark.attrs.styleId)
      if (mark.attrs?.rawRPr) run.rawRPr = String(mark.attrs.rawRPr)
      if (mark.attrs?.themeRFonts) {
        try {
          const parsed = JSON.parse(String(mark.attrs.themeRFonts))
          if (parsed && typeof parsed === 'object') run.themeRFonts = parsed as Run['themeRFonts']
        } catch {
          /* ignore malformed */
        }
      }
      if (mark.attrs?.themeColor) run.themeColor = String(mark.attrs.themeColor)
    } else if (mark.type === 'rprChange') {
      run.rPrChange = {
        author: String(mark.attrs?.author ?? ''),
        ...(mark.attrs?.date ? { date: String(mark.attrs.date) } : {}),
        ...(mark.attrs?.dateUtc ? { dateUtc: String(mark.attrs.dateUtc) } : {}),
        ...(mark.attrs?.id ? { id: String(mark.attrs.id) } : {}),
        ...(mark.attrs?.old
          ? {
              old: mark.attrs.old as NonNullable<Run['rPrChange']>['old'],
              oldRPr: formatXml(mark.attrs.old as Record<string, unknown>),
            }
          : {}),
      }
    }
  }
  return run
}

export function mergeRuns(runs: Run[]): Run[] {
  const merged: Run[] = []
  for (const run of runs) {
    const prev = merged[merged.length - 1]
    // reference markers / index entries / inline math / fields are atomic and
    // never merge — two identical FORMCHECKBOX runs must stay two fields
    const atomic =
      run.noteRef ||
      run.xeTerm !== undefined ||
      run.instrField !== undefined ||
      run.refField !== undefined ||
      run.sdtCheckboxXml !== undefined ||
      run.math ||
      run.sym ||
      run.ptab ||
      run.ruby ||
      run.eqLayout ||
      run.mathTypeFieldXml !== undefined ||
      run.image ||
      prev?.eqLayout ||
      prev?.mathTypeFieldXml !== undefined ||
      prev?.noteRef ||
      prev?.xeTerm !== undefined ||
      prev?.instrField !== undefined ||
      prev?.sdtCheckboxXml !== undefined ||
      prev?.math ||
      prev?.sym ||
      prev?.ptab ||
      prev?.ruby ||
      prev?.image
    if (prev && !atomic && runStyleKey(prev) === runStyleKey(run)) prev.text += run.text
    else merged.push({ ...run })
  }
  return merged
}

/** Font-dialog fields that save from the model (mergeRPrModel rebuilds them when edited) */
export function charFormatKey(run: Run): unknown[] {
  return [
    run.charSpacingTwips ?? null,
    run.charScalePct ?? null,
    run.kernHalfPoints ?? null,
    run.positionHalfPoints ?? null,
    run.caps ?? null,
    run.dstrike ?? null,
    run.vanishOwn ?? null,
  ]
}

function runStyleKey(run: Run): string {
  return JSON.stringify([
    run.rawRPr ?? null,
    run.styleId ?? null,
    run.rtl ?? null,
    !!run.bold,
    !!run.italic,
    !!run.underline,
    !!run.strike,
    run.color ?? null,
    run.sizeHalfPoints ?? null,
    run.font ?? null,
    run.fontAscii ?? null,
    run.eastAsiaFont ?? null,
    run.highlight ?? null,
    run.shading ?? null,
    ...charFormatKey(run),
    run.textOutline ? JSON.stringify(run.textOutline) : null,
    run.vertAlign ?? null,
    run.rPrChange ?? null,
    run.link?.href ?? null,
    run.link?.rId ?? null,
    run.commentIds?.join(' ') ?? null,
    revisionKey(run),
    run.noteRef ? [run.noteRef.kind, run.noteRef.id] : null,
    run.xeTerm ?? null,
    run.refField ?? null,
    run.instrField ?? null,
    run.fldBeginXml ?? null,
    run.fldDirty ?? null,
    run.sdtCheckboxXml ?? null,
    run.sdt
      ? [run.sdt.key, run.sdt.pr, run.sdt.endPr ?? null, run.sdt.text, run.sdt.parent ?? null]
      : null,
    run.math?.omml ?? null,
    run.sym ? [run.sym.font, run.sym.char] : null,
    run.ptab ?? null,
    run.ruby?.xml ?? null,
    ...keptKey(run),
  ])
}

export function revisionKey(run: Run): string | null {
  if (!run.ins && !run.del) return null
  return JSON.stringify([
    run.ins?.author ?? null,
    run.ins?.date ?? null,
    run.ins?.id ?? null,
    run.del?.author ?? null,
    run.del?.date ?? null,
    run.del?.id ?? null,
    run.ins?.move ?? null,
    run.del?.move ?? null,
  ])
}
