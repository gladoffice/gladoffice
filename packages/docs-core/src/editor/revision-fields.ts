// SPDX-License-Identifier: Apache-2.0
// The fields tracked changes record and restore, and the snapshots of them
// (revisions.ts re-exports what other modules import).
import type { Node as PmNode } from '@tiptap/pm/model'

/** transactions carrying this meta are never recorded as revisions */
export const TRACK_IGNORE = 'trackIgnore'

export interface RevisionRange {
  from: number
  to: number
  kind:
    | 'ins'
    | 'del'
    | 'both'
    | 'pPrChange'
    | 'moveFrom'
    | 'moveTo'
    | 'rPrChange'
    | 'rowIns'
    | 'rowDel'
    | 'cellIns'
    | 'cellDel'
    | 'blockIns'
    | 'blockDel'
  author: string
  date?: string
}

export const TRACKED_FORMAT_MARKS = new Set([
  'bold',
  'italic',
  'underline',
  'strike',
  'docTextStyle',
])

export const TEXT_STYLE_FIELDS = [
  'color',
  'sizeHalfPoints',
  'font',
  'fontAscii',
  'charSpacingTwips',
  'charScaleEm',
  'highlight',
  'vertAlign',
  'styleId',
] as const

export const PARAGRAPH_NODE_TYPES = new Set(['docParagraph', 'docHeading', 'docListItem'])
export const PARAGRAPH_FORMAT_FIELDS = [
  'align',
  'lineSpacing',
  'lineRule',
  'lineRawTwips',
  'indentLeft',
  'indentRight',
  'indentFirstLine',
  'spaceBefore',
  'spaceAfter',
  'pageBreakBefore',
  'shadingFill',
  'borders',
  'tabStops',
  'dropCap',
  'bidi',
] as const
export const PARAGRAPH_STRUCTURE_FIELDS = ['styleId', 'level', 'kind', 'numId', 'ilvl'] as const

interface ParagraphSnapshot {
  type: string
  format: Record<string, unknown>
  styleId: unknown
  level: unknown
  kind: unknown
  numId: unknown
  ilvl: unknown
}

export function paragraphSnapshot(node: PmNode): ParagraphSnapshot {
  const format: Record<string, unknown> = {}
  for (const field of PARAGRAPH_FORMAT_FIELDS) format[field] = node.attrs[field] ?? null
  return {
    type: node.type.name,
    format,
    styleId: node.attrs.styleId ?? null,
    level: node.attrs.level ?? null,
    kind: node.attrs.kind ?? null,
    numId: node.attrs.numId ?? null,
    ilvl: node.attrs.ilvl ?? null,
  }
}

export function paragraphPropertiesChanged(before: PmNode, after: PmNode): boolean {
  if (before.type !== after.type) return true
  return [...PARAGRAPH_FORMAT_FIELDS, ...PARAGRAPH_STRUCTURE_FIELDS].some(
    (field) => (before.attrs[field] ?? null) !== (after.attrs[field] ?? null),
  )
}

/** strip a tracked-change marker element from raw trPr/tcPr bytes; empty container → null */
export function stripTrackMarker(
  raw: string | null,
  tag: string,
  container: string,
): string | null {
  if (!raw) return raw
  const out = raw
    .replace(new RegExp(`<${tag}[^>]*/>`, 'g'), '')
    .replace(new RegExp(`<${tag}[^>]*>[\\s\\S]*?</${tag}>`, 'g'), '')
  if (new RegExp(`^<${container}(?:\\s[^>]*)?>\\s*</${container}>$`).test(out)) return null
  return out
}

/**
 * The paragraphs whose inserted mark (`paraMarkIns`) an accept takes in: those an accepted
 * insertion touches, or every one (Accept All). Original numbers them again (list-numbering.ts).
 */
export function acceptedParagraphMarks(
  doc: PmNode,
  ranges: ReadonlyArray<{ from: number; to: number; kind: string }>,
  mode: 'accept' | 'reject',
  every: boolean,
): number[] {
  const out: number[] = []
  if (mode !== 'accept') return out
  const take = (node: PmNode, pos: number) => {
    if (PARAGRAPH_NODE_TYPES.has(node.type.name) && node.attrs.paraMarkIns) out.push(pos)
  }
  if (every) doc.descendants(take)
  else
    for (const r of ranges)
      if (r.kind === 'ins' || r.kind === 'moveTo' || r.kind === 'blockIns')
        doc.nodesBetween(r.from, r.to, take)
  return [...new Set(out)]
}

export function formatSnapshot(node: PmNode): Record<string, unknown> {
  const textStyle = node.marks.find((m) => m.type.name === 'docTextStyle')
  const snapshot: Record<string, unknown> = {
    bold: node.marks.some((m) => m.type.name === 'bold'),
    italic: node.marks.some((m) => m.type.name === 'italic'),
    underline: node.marks.some((m) => m.type.name === 'underline'),
    strike: node.marks.some((m) => m.type.name === 'strike'),
  }
  for (const field of TEXT_STYLE_FIELDS) {
    const value = textStyle?.attrs[field]
    if (value !== null && value !== undefined) snapshot[field] = value
  }
  return snapshot
}
