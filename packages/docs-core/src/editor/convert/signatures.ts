// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Block, GeneratedBlock, ParaFormat, Run } from '@gladoffice/docx-engine'
import { mergeRuns, charFormatKey, revisionKey } from './generated-blocks'
import { withoutFormatRecord } from '../revision-fields'
import { keptKey } from './run-kept'

// ---- signatures: "did the user actually change this block?" ----

/** Navigation filtering does not change a saved hyperlink's identity. */
const linkKey = (run: Run): string | null => run.link?.href ?? null

const sdtKey = ({ sdt }: Run): unknown =>
  sdt ? [sdt.key, sdt.pr, sdt.endPr ?? null, sdt.text, sdt.parent ?? null] : null

export function normalizedRuns(runs: Run[]): unknown[] {
  const merged = mergeRuns(runs)
  // Word may close nested or overlapping ranges in either order at one position.
  for (let i = 0; i < merged.length; i++) {
    if (!merged[i]!.rangeMark?.bookmark) continue
    let j = i + 1
    while (merged[j]?.rangeMark?.bookmark) j++
    if (j > i + 1)
      merged.splice(
        i,
        j - i,
        ...merged
          .slice(i, j)
          .sort((a, b) => a.rangeMark!.name.localeCompare(b.rangeMark!.name, 'en')),
      )
    i = j - 1
  }
  return merged.map((r) =>
    // a picture/rule run's rPr-derived display fields do not survive the image
    // node round trip; its identity is the fragment plus the raw rPr it re-emits
    r.text === '' && r.image
      ? [
          'image',
          r.rawRPr ?? null,
          r.image.xml,
          r.image.newImage ?? null,
          linkKey(r),
          r.commentIds?.join(' ') ?? null,
          revisionKey(r),
          sdtKey(r),
        ]
      : [
          r.text,
          withoutFormatRecord(r.rawRPr) ?? null,
          // a tracked format change: the editor's, or the file's own
          !!r.rPrChange || withoutFormatRecord(r.rawRPr) !== r.rawRPr,
          r.styleId ?? null,
          !!r.bold,
          !!r.italic,
          !!r.underline,
          !!r.strike,
          r.color ?? null,
          r.sizeHalfPoints ?? null,
          r.font ?? null,
          r.fontAscii ?? null,
          r.eastAsiaFont ?? null,
          r.highlight ?? null,
          ...charFormatKey(r),
          r.vertAlign ?? null,
          linkKey(r),
          r.commentIds?.join(' ') ?? null,
          revisionKey(r),
          r.noteRef ? [r.noteRef.kind, r.noteRef.id] : null,
          r.xeTerm ?? null,
          r.refField ?? null,
          r.instrField ?? null,
          // the editor numbers a field of one run that the reader left without a part
          r.zoteroFieldPart === 'single' ? null : (r.zoteroFieldPart ?? null),
          r.fldCodeXml ?? null,
          r.fldBeginXml ?? null,
          r.fldDirty ?? null,
          r.sdtCheckboxXml ?? null,
          sdtKey(r),
          r.math?.omml ?? null,
          r.sym ? [r.sym.font, r.sym.char] : null,
          r.ptab ?? null,
          r.ruby?.xml ?? null,
          r.image?.xml ?? null,
          ...keptKey(r),
        ],
  )
}

/** same indent twips in two paragraph formats (an explicit 0 differs from unset, as emitted) */
export function indentSame(a: ParaFormat | undefined, b: ParaFormat | undefined): boolean {
  const norm = (v: number | undefined) => (v !== undefined ? Math.round(v) : null)
  return (
    norm(a?.indentLeft) === norm(b?.indentLeft) &&
    norm(a?.indentRight) === norm(b?.indentRight) &&
    norm(a?.indentFirstLine) === norm(b?.indentFirstLine)
  )
}

export function normalizedFormat(format: ParaFormat | undefined): unknown {
  if (!format) return null
  const key = [
    format.align ?? null,
    format.lineSpacing ?? null,
    format.lineRule ?? null,
    format.lineRawTwips ?? null,
    format.bidi || null,
    format.indentLeft ?? null,
    format.indentRight ?? null,
    format.indentFirstLine ?? null,
    format.spaceBefore ?? null,
    format.spaceAfter ?? null,
    format.pageBreakBefore || null,
    format.keepNext ?? null,
    format.keepLines ?? null,
    format.widowControl ?? null,
    format.suppressLineNumbers ?? null,
    format.contextualSpacing ?? null,
    format.shadingFill ?? null,
    format.borders ?? null,
    format.borderLines ? JSON.stringify(format.borderLines) : null,
    format.tabStops ? JSON.stringify(format.tabStops) : null,
    format.dropCap ? JSON.stringify(format.dropCap) : null,
    format.autoSpace ?? null,
    format.wordWrap ?? null,
    format.overflowPunct ?? null,
    format.emptyRunSizeHalfPoints ?? null,
    format.indentChars ? JSON.stringify(format.indentChars) : null,
    format.spacingLines ? JSON.stringify(format.spacingLines) : null,
  ]
  // a format with only display-only fields (borderReset...) saves as none: the editor
  // hands back no format for it, which must not read as an edit
  return key.every((v) => v === null) ? null : key
}

export function signatureOfBlock(block: Block): string {
  return JSON.stringify({
    type: block.type,
    level: block.level ?? null,
    styleId: block.styleId ?? null,
    list: block.list ? [block.list.kind, block.list.numId, block.list.ilvl] : null,
    format: normalizedFormat(block.format),
    bookmarks: block.bookmarks ?? null,
    hiddenBookmarks: block.hiddenBookmarks ?? null,
    commentStarts: block.commentStarts ?? null,
    commentEnds: block.commentEnds ?? null,
    runs: normalizedRuns(block.runs ?? []),
    // include pPrChangeInfo in signature: present = has pPrChange, absent = clean
    pPrChange: block.pPrChangeInfo ? JSON.stringify(block.pPrChangeInfo) : null,
    paraMarkIns: block.paraMarkIns ? JSON.stringify(block.paraMarkIns) : null,
    paraMarkDel: block.paraMarkDel ? JSON.stringify(block.paraMarkDel) : null,
  })
}

export function signatureOfGenerated(block: GeneratedBlock): string {
  return JSON.stringify({
    type: block.type,
    level: block.level ?? null,
    styleId: block.styleId ?? null,
    list: block.list ? [block.list.kind, block.list.numId, block.list.ilvl] : null,
    format: normalizedFormat(block.format),
    bookmarks: block.bookmarks ?? null,
    hiddenBookmarks: block.hiddenBookmarks ?? null,
    commentStarts: block.commentStarts ?? null,
    commentEnds: block.commentEnds ?? null,
    runs: normalizedRuns(block.runs),
    // include pPrChange in signature: null (accepted/rejected) != non-null (has pPrChange)
    pPrChange: block.pPrChange ?? null,
    paraMarkIns: block.paraMarkIns ?? null,
    paraMarkDel: block.paraMarkDel ?? null,
  })
}
