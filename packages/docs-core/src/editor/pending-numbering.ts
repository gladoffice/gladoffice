// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * List numbering made in the editor before a save (docs/spec/docs-shared-agent.md, List
 * numbering): the pending state the save writes (`SaveOptions.numbering`) and the rules every
 * writer shares, the ribbon and dialogs (apps/docs numbering-actions), the agent and the command
 * line. The marker overlay is a function of the file's definitions and this state, so whatever
 * installs the state (an AI edit, Undo, a dialog) shows the same markers.
 */
import type { Transaction } from '@tiptap/pm/state'
import type { Node as PmNode } from '@tiptap/pm/model'
import {
  customLevelFromNumberingLevel,
  numberingLevelFromCustom,
  type CustomNumberingLevel,
  type NumberingDef,
} from '@gladoffice/docx-engine'

/** Pending numbering definitions to append (saved via SaveOptions.numbering) */
export interface PendingNumbering {
  newDefs: Array<{
    numId: string
    kind: 'bullet' | 'ordered'
    levels?: CustomNumberingLevel[]
  }>
  restartNums: Array<{
    numId: string
    abstractNumId: string
    startOverrides: Record<number, number>
  }>
  /** one w:lvl of an existing abstractNum rewritten (Adjust List Indents on a parsed list) */
  levelEdits: Array<{
    abstractNumId: string
    ilvl: number
    level: CustomNumberingLevel
  }>
  /** picture bullets (w:numPicBullet) referenced by pending levels */
  picBullets: Array<{ id: number; base64: string; mime: 'image/png' | 'image/jpeg' | 'image/gif' }>
}

export const EMPTY_PENDING_NUMBERING: PendingNumbering = {
  newDefs: [],
  restartNums: [],
  levelEdits: [],
  picBullets: [],
}

export function pendingNumberingDirty(p: PendingNumbering): boolean {
  return (
    p.newDefs.length > 0 ||
    p.restartNums.length > 0 ||
    p.levelEdits.length > 0 ||
    p.picBullets.length > 0
  )
}

/** Number styles offered by the define dialogs (Word's list, CJK formats included) */
export const LIST_NUM_FMTS = [
  'decimal',
  'decimalZero',
  'upperRoman',
  'lowerRoman',
  'upperLetter',
  'lowerLetter',
  'ordinal',
  'cardinalText',
  'ordinalText',
  'decimalEnclosedCircle',
  'decimalEnclosedParen',
  'decimalFullWidth',
  'chineseCounting',
  'chineseCountingThousand',
  'chineseLegalSimplified',
  'ideographTraditional',
  'ideographZodiac',
  'ideographLegalTraditional',
  'ideographEnclosedCircle',
  'japaneseCounting',
  'aiueoFullWidth',
  'irohaFullWidth',
  'koreanDigital',
  'ganada',
  'chosung',
  'russianLower',
  'russianUpper',
  'lowerGreek',
  'upperGreek',
  'none',
] as const

/** the abstractNum id the overlay gives a definition the save has not written yet */
export const pendingAbstractId = (numId: string): string => `pending-${numId}`

/** A new list without its own levels: the blank template's five levels of its kind */
export function defaultListLevels(kind: 'bullet' | 'ordered'): CustomNumberingLevel[] {
  return Array.from({ length: 5 }, (_, i) => ({
    numFmt: kind === 'bullet' ? 'bullet' : 'decimal',
    lvlText: kind === 'bullet' ? '' : `%${i + 1}.`,
    indentLeft: 720 * (i + 1),
    hanging: 360,
  }))
}

/** A level a definition does not have yet: decimal, one indent step deeper */
export const fallbackLevel = (ilvl: number): CustomNumberingLevel => ({
  numFmt: 'decimal',
  lvlText: `%${ilvl + 1}.`,
  indentLeft: 720 * (ilvl + 1),
  hanging: 360,
})

/**
 * The next free numId: above the blank template's 1 and 2, the file's ids, the pending ones
 * and the floor (raised to the id returned, so two calls never share one).
 */
export function nextNumId(
  parsed: Iterable<string>,
  pending: PendingNumbering,
  floor: { current: number },
): string {
  let max = 2
  const ids = [
    ...parsed,
    ...pending.newDefs.map((d) => d.numId),
    ...pending.restartNums.map((r) => r.numId),
  ]
  for (const id of ids) max = Math.max(max, parseInt(id, 10) || 0)
  max = Math.max(max, floor.current)
  floor.current = max + 1
  return String(max + 1)
}

/** data URL of a picture bullet: a pending one, else one a parsed level carries */
export function picBulletSrc(
  parsed: ReadonlyMap<string, NumberingDef>,
  pending: PendingNumbering,
  id: number | undefined,
): string | undefined {
  if (id === undefined) return undefined
  const pic = pending.picBullets.find((p) => p.id === id)
  if (pic) return `data:${pic.mime};base64,${pic.base64}`
  for (const def of parsed.values())
    for (const level of Object.values(def.levels))
      if (level.picBulletId === id && level.picBulletSrc) return level.picBulletSrc
  return undefined
}

/**
 * The definitions the editor numbers with: the file's, then the pending new definitions,
 * restarts (a new w:num over the same abstractNum) and level edits (every w:num over that
 * abstractNum changes, as in Word). The file's map is never changed.
 */
export function pendingNumberingDefs(
  parsed: ReadonlyMap<string, NumberingDef>,
  pending: PendingNumbering,
): Map<string, NumberingDef> {
  const defs = new Map(parsed)
  const level = (l: CustomNumberingLevel) =>
    numberingLevelFromCustom(l, picBulletSrc(parsed, pending, l.picBulletId))
  for (const d of pending.newDefs) {
    const levels = d.levels ?? defaultListLevels(d.kind)
    defs.set(d.numId, {
      numId: d.numId,
      abstractNumId: pendingAbstractId(d.numId),
      levels: Object.fromEntries(levels.map((l, i) => [i, level(l)])),
      startOverrides: {},
    })
  }
  for (const r of pending.restartNums) {
    const source = [...defs.values()].find((d) => d.abstractNumId === r.abstractNumId)
    if (source) defs.set(r.numId, { ...source, numId: r.numId, startOverrides: r.startOverrides })
  }
  for (const edit of pending.levelEdits)
    for (const [id, def] of defs)
      if (def.abstractNumId === edit.abstractNumId)
        defs.set(id, { ...def, levels: { ...def.levels, [edit.ilvl]: level(edit.level) } })
  return defs
}

/**
 * One level of `def` rewritten (Adjust List Indents, Define on an existing list). Word edits
 * the abstractNum in place, so every list sharing it changes: a pending definition gets the
 * level in its own levels, a parsed one a level edit for the save.
 */
export function withLevelEdit(
  pending: PendingNumbering,
  def: NumberingDef,
  ilvl: number,
  level: CustomNumberingLevel,
): PendingNumbering {
  const abstractNumId = def.abstractNumId
  if (abstractNumId.startsWith('pending-')) {
    const pendingNumId = abstractNumId.slice('pending-'.length)
    return {
      ...pending,
      newDefs: pending.newDefs.map((d) => {
        if (d.numId !== pendingNumId) return d
        const levels = d.levels
          ? [...d.levels]
          : Object.keys(def.levels)
              .map(Number)
              .sort((a, b) => a - b)
              .map((i) => customLevelFromNumberingLevel(def.levels[i]))
        while (levels.length <= ilvl) levels.push(fallbackLevel(levels.length))
        levels[ilvl] = level
        return { ...d, levels }
      }),
    }
  }
  return {
    ...pending,
    levelEdits: [
      ...pending.levelEdits.filter((e) => !(e.abstractNumId === abstractNumId && e.ilvl === ilvl)),
      { abstractNumId, ilvl, level },
    ],
  }
}

interface PmJsonNode {
  type?: string
  attrs?: Record<string, unknown>
  content?: PmJsonNode[]
}

/**
 * Pending definitions no list item references (a list made by the ribbon or
 * autocorrect, then undone or reverted with Backspace) are left out of the
 * save. Undo/redo only touch the document, so the document is the one source
 * of truth for which definitions matter.
 */
export function pruneUnreferencedNumbering(
  pending: PendingNumbering,
  doc: PmJsonNode,
): PendingNumbering {
  const used = new Set<string>()
  const walk = (node: PmJsonNode) => {
    if (node.type === 'docListItem' && node.attrs?.numId != null) used.add(String(node.attrs.numId))
    node.content?.forEach(walk)
  }
  walk(doc)
  const newDefs = pending.newDefs.filter((d) => used.has(d.numId))
  const picIds = new Set<number>()
  for (const d of newDefs)
    for (const l of d.levels ?? []) if (l.picBulletId !== undefined) picIds.add(l.picBulletId)
  for (const e of pending.levelEdits)
    if (e.level.picBulletId !== undefined) picIds.add(e.level.picBulletId)
  return {
    newDefs,
    restartNums: pending.restartNums.filter((r) => used.has(r.numId)),
    levelEdits: pending.levelEdits,
    picBullets: pending.picBullets.filter((p) => picIds.has(p.id)),
  }
}

/** Steps for "from top-level block `startIdx` onward, items of oldNumId become newNumId", appended to `tr` */
export function rewriteNumIdForward(
  tr: Transaction,
  startIdx: number,
  oldNumId: string,
  newNumId: string,
): Transaction {
  tr.doc.forEach((node, offset, idx) => {
    if (idx < startIdx) return
    if (node.type.name === 'docListItem' && node.attrs.numId === oldNumId) {
      tr.setNodeMarkup(offset, undefined, { ...node.attrs, numId: newNumId })
    }
  })
  return tr
}

/** numId of the nearest list before top-level block `startIdx` that is not `curNumId` */
export function previousListNumId(doc: PmNode, startIdx: number, curNumId: string): string | null {
  let prev: string | null = null
  doc.forEach((node, _offset, idx) => {
    if (idx >= startIdx) return
    if (node.type.name === 'docListItem' && node.attrs.numId && node.attrs.numId !== curNumId)
      prev = node.attrs.numId as string
  })
  return prev
}
