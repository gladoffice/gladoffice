// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * List numbering made in the editor before a save (docs/spec/docs-shared-agent.md, List
 * numbering): the pending state the save writes (`SaveOptions.numbering`) and the rules every
 * writer shares, the ribbon and dialogs (apps/docs numbering-actions), the agent and the command
 * line. The marker overlay derived from it and a level rewrite load on use
 * (numbering-overlay.ts).
 */
import type { Transaction } from '@tiptap/pm/state'
import type { Node as PmNode } from '@tiptap/pm/model'
import type { CustomNumberingLevel, NumberingDef } from '@gladoffice/docx-engine'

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
    overrideNumId?: string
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

/**
 * Where a pending numbering state lives, as the agent reaches it (`AiDocExtras.lists`): the
 * controller's store (or its draft while a call prepares), the command line's copy. The list
 * ops build their access from it when their code loads (ai/list-ops.ts).
 */
export interface PendingNumberingPort {
  parsed(): ReadonlyMap<string, NumberingDef> | undefined
  get(): PendingNumbering
  set(next: PendingNumbering): void
}

/** A new list without its own levels: the blank template's five levels of its kind */
export function defaultListLevels(kind: 'bullet' | 'ordered'): CustomNumberingLevel[] {
  return Array.from({ length: 5 }, (_, i) => ({
    numFmt: kind === 'bullet' ? 'bullet' : 'decimal',
    lvlText: kind === 'bullet' ? '' : `%${i + 1}.`,
    indentLeft: 720 * (i + 1),
    hanging: 360,
  }))
}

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
  const restartNums = pending.restartNums.filter((r) => used.has(r.numId))
  // a restart of a definition that is pending too needs it
  for (const { abstractNumId: id } of restartNums)
    if (id.startsWith('pending-')) used.add(id.slice('pending-'.length))
  // a definition linked to a style (heading numbering) is used through that style
  const newDefs = pending.newDefs.filter(
    (d) => used.has(d.numId) || d.levels?.some((l) => l.pStyle),
  )
  const picIds = new Set<number>()
  for (const d of newDefs)
    for (const l of d.levels ?? []) if (l.picBulletId !== undefined) picIds.add(l.picBulletId)
  for (const e of pending.levelEdits)
    if (e.level.picBulletId !== undefined) picIds.add(e.level.picBulletId)
  return {
    newDefs,
    restartNums,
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
