// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * List numbering actions: allocating numIds, new list definitions, restart /
 * continue numbering. Extracted from App.tsx; the App component passes a
 * NumberingContext built fresh per call so state never goes stale. The list
 * dialogs' own actions load with them (numbering-dialog-actions.ts).
 */
import type { Editor } from '@tiptap/core'
import type { Transaction } from '@tiptap/pm/state'
import {
  customLevelFromNumberingLevel,
  numberingLevelFromCustom,
  type CustomNumberingLevel,
  type NumberingDef,
  type NumberingLevel,
} from '@gladoffice/docx-engine'
import {
  defaultListLevels,
  nextNumId as nextPendingNumId,
  picBulletSrc as pendingPicBulletSrc,
  previousListNumId as previousListBefore,
  rewriteNumIdForward as rewriteNumIdForwardSteps,
} from '@gladoffice/docs-core/editor/pending-numbering'
import { settleListNumbers, type ListRestart } from '@gladoffice/docs-core/editor/list-starts'
import type { DocState, PendingNumbering } from './doc-state'
import { t } from '@gladoffice/docs-core/i18n/locale'

export { pruneUnreferencedNumbering } from '@gladoffice/docs-core/editor/pending-numbering'

/** The App state the numbering actions need; built fresh per call. */
export interface NumberingContext {
  editor: Editor | null
  doc: DocState | null
  pendingNumbering: PendingNumbering
  setPendingNumbering: (update: (prev: PendingNumbering) => PendingNumbering) => void
  numIdFloorRef: { current: number }
  setStatus: (status: string) => void
  /** runs a change of the pending numbering, and of the list items with it, as one undo step */
  withStoreUndo: (change: () => void) => void
  /** a level linked to a paragraph style also puts w:numPr on that style (Word writes both) */
  linkStyle?: (styleId: string, numId: string, ilvl: number) => void
}

export function nextNumId(ctx: NumberingContext): string {
  return nextPendingNumId(
    ctx.doc?.parsed.numbering.keys() ?? [],
    ctx.pendingNumbering,
    ctx.numIdFloorRef,
  )
}

/** Instant display of editor markers: inject pending definitions into listNumbering storage (re-parsing takes over after save) */
export function overlayNumberingDef(ctx: NumberingContext, def: NumberingDef): void {
  if (!ctx.editor) return
  const store = ctx.editor.storage.listNumbering as { defs: Map<string, NumberingDef> }
  store.defs = new Map(store.defs).set(def.numId, def)
}

/** Fallback when a new list can't reuse a numId: adopt an existing same-kind definition, otherwise create a new one */
function createNumberingDef(ctx: NumberingContext, kind: 'bullet' | 'ordered'): string {
  // brand-new abstractNum + num (blank template style; when the part is missing the engine creates the part too)
  const numId = nextNumId(ctx)
  ctx.setPendingNumbering((p) => ({ ...p, newDefs: [...p.newDefs, { numId, kind }] }))
  overlayNumberingDef(ctx, {
    numId,
    abstractNumId: `pending-${numId}`,
    levels: Object.fromEntries(
      defaultListLevels(kind).map((l, i) => [i, numberingLevelFromCustom(l)]),
    ),
    startOverrides: {},
  })
  return numId
}

/** New list definitions with custom levels (bullet library / numbering library / multilevel gallery / define dialog) */
export function createCustomListDef(
  ctx: NumberingContext,
  levels: CustomNumberingLevel[],
): string | null {
  if (!ctx.doc || levels.length === 0) return null
  const kind = levels[0].numFmt === 'bullet' ? ('bullet' as const) : ('ordered' as const)
  const numId = nextNumId(ctx)
  ctx.setPendingNumbering((p) => ({ ...p, newDefs: [...p.newDefs, { numId, kind, levels }] }))
  overlayNumberingDef(ctx, {
    numId,
    abstractNumId: `pending-${numId}`,
    levels: Object.fromEntries(
      levels.map((l, i) => [i, numberingLevelFromCustom(l, picBulletSrc(ctx, l.picBulletId))]),
    ),
    startOverrides: {},
  })
  levels.forEach((l, i) => {
    if (l.pStyle) ctx.linkStyle?.(l.pStyle, numId, i)
  })
  return numId
}

/** data URL of a pending picture bullet (parsed ones already carry picBulletSrc on the level) */
export function picBulletSrc(ctx: NumberingContext, id: number | undefined): string | undefined {
  return pendingPicBulletSrc(ctx.doc?.parsed.numbering ?? new Map(), ctx.pendingNumbering, id)
}

/** The list the caret is in: its definition (overlay first) and the caret's level */
export function currentListTarget(ctx: NumberingContext): {
  numId: string
  ilvl: number
  def: NumberingDef
  level: NumberingLevel | undefined
} | null {
  if (!ctx.editor || !ctx.doc) return null
  const attrs = ctx.editor.getAttributes('docListItem')
  const numId = attrs?.numId as string | null | undefined
  if (numId == null) return null
  const store = ctx.editor.storage.listNumbering as { defs: Map<string, NumberingDef> }
  const def = store.defs.get(String(numId)) ?? ctx.doc.parsed.numbering.get(String(numId))
  if (!def) return null
  const ilvl = Number(attrs.ilvl) || 0
  return { numId: String(numId), ilvl, def, level: def.levels[ilvl] }
}

/** Right-click / gallery: move the caret's list items to a level (1-9 shown to the user as 0-8 here) */
export function changeListLevel(editor: Editor, ilvl: number): boolean {
  if (!editor.isActive('docListItem')) return false
  const next = Math.min(Math.max(ilvl, 0), 8)
  return editor.chain().focus().updateAttributes('docListItem', { ilvl: next }).run()
}

/** A new list over the same definition whose level `ilvl` starts at `value`; its numId */
export function restartList(
  ctx: NumberingContext,
  def: NumberingDef,
  ilvl: number,
  value: number,
): string {
  const restart = { numId: nextNumId(ctx), startOverrides: { [ilvl]: value } }
  ctx.setPendingNumbering((p) => ({
    ...p,
    restartNums: [
      ...p.restartNums,
      { ...restart, abstractNumId: def.abstractNumId, overrideNumId: def.levelOverrides?.numId },
    ],
  }))
  overlayNumberingDef(ctx, { ...def, ...restart })
  return restart.numId
}

export function allocateListNumId(
  ctx: NumberingContext,
  kind: 'bullet' | 'ordered',
): string | null {
  if (!ctx.doc) return null
  // the document already has a same-kind numbering definition (even if unused in the body): the new num points at its abstractNum
  const match = [...ctx.doc.parsed.numbering.values()].find(
    (d) => (d.levels[0]?.numFmt === 'bullet') === (kind === 'bullet'),
  )
  return match ? restartList(ctx, match, 0, 1) : createNumberingDef(ctx, kind)
}

/**
 * Definitions for the lists of a w:altChunk saved as native content
 * (docs/spec/docs-alt-chunks.md): the chunk's numbering lives only in the parsed
 * model, under abstract ids the parser prefixed with "altChunk".
 */
export function altChunkNumbering(
  pending: PendingNumbering,
  numbering: ReadonlyMap<string, NumberingDef>,
  numIds: readonly string[],
): PendingNumbering {
  const newDefs = [...new Set(numIds)].flatMap((numId) => {
    const def = numbering.get(numId)
    if (
      !def?.abstractNumId.startsWith('altChunk') ||
      pending.newDefs.some((d) => d.numId === numId)
    )
      return []
    // levels 0..n-1 without gaps, as the abstractNum writer expects
    const levels: CustomNumberingLevel[] = []
    for (let ilvl = 0; ilvl < 9 && def.levels[ilvl]; ilvl++) {
      // the chunk's picture bullets are not in this package: keep the glyph
      const { picBulletId: _picture, ...level } = customLevelFromNumberingLevel(def.levels[ilvl])
      levels.push(level)
    }
    const kind: 'bullet' | 'ordered' = levels[0]?.numFmt === 'bullet' ? 'bullet' : 'ordered'
    return [levels.length ? { numId, kind, levels } : { numId, kind }]
  })
  return newDefs.length ? { ...pending, newDefs: [...pending.newDefs, ...newDefs] } : pending
}

/** From the cursor's block onward, move list items sharing the numId to a new numId (Word: restart applies to all later items of that list) */
function rewriteNumIdForward(ctx: NumberingContext, oldNumId: string, newNumId: string): void {
  if (!ctx.editor) return
  const { state, view } = ctx.editor
  view.dispatch(
    rewriteNumIdForwardSteps(state.tr, state.selection.$from.index(0), oldNumId, newNumId),
  )
}

/** numId of the nearest earlier list that is not the caret's own */
export function previousListNumId(editor: Editor, curNumId: string): string | null {
  return previousListBefore(editor.state.doc, editor.state.selection.$from.index(0), curNumId)
}

/** Context menu: restart numbering (new num + startOverride pointing at the same abstractNum;
 *  lists with no definition (numId=0 / CSS counters) get a new definition, naturally starting at 1) */
export function restartNumbering(ctx: NumberingContext): void {
  if (!ctx.editor || !ctx.doc) return
  const attrs = ctx.editor.getAttributes('docListItem')
  const oldNumId = attrs?.numId as string | null
  if (oldNumId == null) return
  const store = ctx.editor.storage.listNumbering as { defs: Map<string, NumberingDef> }
  const def = store.defs.get(String(oldNumId)) ?? ctx.doc.parsed.numbering.get(String(oldNumId))
  ctx.withStoreUndo(() => {
    const numId = def
      ? restartList(ctx, def, Number(attrs.ilvl) || 0, 1)
      : createNumberingDef(ctx, (attrs.kind as 'bullet' | 'ordered') ?? 'ordered')
    rewriteNumIdForward(ctx, String(oldNumId), numId)
  })
  ctx.setStatus(t('appNumberingRestarted'))
}

/** Context menu: continue numbering (merge back into the previous list's numId; the count continues) */
export function continueNumbering(ctx: NumberingContext): void {
  if (!ctx.editor) return
  const attrs = ctx.editor.getAttributes('docListItem')
  const curNumId = attrs?.numId as string | null
  if (!curNumId) return
  const prevNumId = previousListNumId(ctx.editor, String(curNumId))
  if (!prevNumId) return
  rewriteNumIdForward(ctx, String(curNumId), prevNumId)
  ctx.setStatus(t('appNumberingContinued'))
}

/**
 * Gives list items without a numId (a list made where the document had none) the
 * document's list of their kind, or a new one, and new items the number their HTML set
 * (`restart`). The fill joins the history event of the edit that made the items: a
 * separate event would be undone on its own and filled again at once, so Undo (and the
 * AI's Undo run) could never get past it.
 */
export function installListNumIdFill(
  editor: Editor,
  allocate: (kind: 'bullet' | 'ordered') => string | null,
  restart: ListRestart,
): () => void {
  const fill = ({ transaction }: { transaction: Transaction }) => {
    const missing: Array<{ pos: number; attrs: Record<string, unknown> }> = []
    const reuse: Partial<Record<'bullet' | 'ordered', string>> = {}
    let numbered = false
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name !== 'docListItem') return
      const kind = (node.attrs.kind as 'bullet' | 'ordered') ?? 'bullet'
      numbered ||= node.attrs.setNumber !== null
      if (node.attrs.numId !== null) {
        if (!reuse[kind]) reuse[kind] = String(node.attrs.numId)
        return
      }
      missing.push({ pos, attrs: node.attrs })
    })
    if (missing.length === 0 && !numbered) return
    const idOf: Partial<Record<'bullet' | 'ordered', string | null>> = {}
    let tr = editor.state.tr
    for (const item of missing) {
      const kind = (item.attrs.kind as 'bullet' | 'ordered') ?? 'bullet'
      if (!(kind in idOf)) idOf[kind] = reuse[kind] ?? allocate(kind)
      const numId = idOf[kind]
      if (numId) tr = tr.setNodeMarkup(item.pos, undefined, { ...item.attrs, numId })
    }
    if (numbered) settleListNumbers(tr, () => editor.storage.listNumbering.defs, restart)
    if (tr.docChanged) editor.view.dispatch(tr.setMeta('appendedTransaction', transaction))
  }
  editor.on('update', fill)
  return () => {
    editor.off('update', fill)
  }
}
