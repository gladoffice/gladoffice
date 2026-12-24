// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * The list dialogs' numbering actions (Define New Bullet's picture, Set Numbering Value,
 * Adjust List Indents), moved out of numbering-actions.ts: they load with the list dialogs
 * (`docsDialogs.listActions`, `docs-text`), never with Docs' first open
 * (docs/spec/docs-shared-agent.md, Laziness and budget).
 */
import type { Editor } from '@tiptap/core'
import {
  computeListValues,
  customLevelFromNumberingLevel,
  numberingLevelFromCustom,
  type CustomNumberingLevel,
  type ListItemRef,
  type NumberingDef,
} from '@gladoffice/docx-engine'
import { rewriteNumIdForward } from '@gladoffice/docs-core/editor/pending-numbering'
import { fallbackLevel, withLevelEdit } from '@gladoffice/docs-core/editor/numbering-overlay'
import { t } from '@gladoffice/docs-core/i18n/locale'
import {
  currentListTarget,
  nextNumId,
  overlayNumberingDef,
  picBulletSrc,
  previousListNumId,
  type NumberingContext,
} from './numbering-actions'

/** Register picture-bullet bytes; the returned id goes into a level's picBulletId */
export function addPictureBullet(
  ctx: NumberingContext,
  image: { base64: string; mime: 'image/png' | 'image/jpeg' | 'image/gif' },
): number {
  let max = 0
  for (const def of ctx.doc?.parsed.numbering.values() ?? [])
    for (const level of Object.values(def.levels))
      if (level.picBulletId !== undefined) max = Math.max(max, level.picBulletId)
  for (const pic of ctx.pendingNumbering.picBullets) max = Math.max(max, pic.id)
  const id = max + 1
  ctx.setPendingNumbering((p) => ({ ...p, picBullets: [...p.picBullets, { id, ...image }] }))
  // the overlay for a definition created in the same click reads the id from this list
  ctx.pendingNumbering = {
    ...ctx.pendingNumbering,
    picBullets: [...ctx.pendingNumbering.picBullets, { id, ...image }],
  }
  return id
}

/**
 * Rewrite one level of the caret's list definition (Adjust List Indents, Define on
 * an existing list). Word edits the abstractNum in place, so every list sharing
 * it changes: pending definitions are patched in the pending state, parsed ones
 * become a levelEdit for the save.
 */
export function editListLevel(
  ctx: NumberingContext,
  patch: Partial<CustomNumberingLevel>,
  ilvlOverride?: number,
): boolean {
  const target = currentListTarget(ctx)
  if (!target || !ctx.editor) return false
  const ilvl = ilvlOverride ?? target.ilvl
  const base: CustomNumberingLevel = target.def.levels[ilvl]
    ? customLevelFromNumberingLevel(target.def.levels[ilvl])
    : fallbackLevel(ilvl)
  const level: CustomNumberingLevel = { ...base, ...patch }
  const abstractNumId = target.def.abstractNumId
  const store = ctx.editor.storage.listNumbering as { defs: Map<string, NumberingDef> }
  const overlay = numberingLevelFromCustom(level, picBulletSrc(ctx, level.picBulletId))
  const next = new Map(store.defs)
  for (const [id, def] of next) {
    if (def.abstractNumId !== abstractNumId) continue
    next.set(id, { ...def, levels: { ...def.levels, [ilvl]: overlay } })
  }
  ctx.withStoreUndo(() => {
    ctx.setPendingNumbering((p) => withLevelEdit(p, target.def, ilvl, level))
    store.defs = next
    if (level.pStyle) ctx.linkStyle?.(level.pStyle, target.numId, ilvl)
  })
  // the marker plugin recomputes when the defs table identity changes on the next transaction
  ctx.editor.view.dispatch(ctx.editor.state.tr)
  return true
}

/** The number the caret's item shows now (1 for bullets / unknown definitions) */
export function currentListValue(editor: Editor | null, numId: string, ilvl: number): number {
  if (!editor) return 1
  const store = editor.storage.listNumbering as { defs: Map<string, NumberingDef> }
  const refs: ListItemRef[] = []
  let caretIndex = -1
  const { $from } = editor.state.selection
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name !== 'docListItem') return true
    if (pos <= $from.pos && $from.pos <= pos + node.nodeSize) caretIndex = refs.length
    refs.push({
      numId: (node.attrs.numId as string | null) ?? null,
      ilvl: Number(node.attrs.ilvl) || 0,
    })
    return false
  })
  if (caretIndex < 0) return 1
  const values = computeListValues(refs, store.defs)
  void numId
  void ilvl
  return values[caretIndex] ?? 1
}

/** whether some earlier list (a different numId) exists for "Continue from previous list" */
export function hasPreviousList(editor: Editor | null, numId: string): boolean {
  if (!editor) return false
  const startIdx = editor.state.selection.$from.index(0)
  let found = false
  editor.state.doc.forEach((node, _offset, idx) => {
    if (idx >= startIdx || found) return
    if (node.type.name === 'docListItem' && node.attrs.numId && node.attrs.numId !== numId)
      found = true
  })
  return found
}

/**
 * Set Numbering Value: start a new list at `value` (new w:num on the same
 * abstractNum with a startOverride), or continue the previous list — with a
 * skipped-to value when the user advances it.
 */
export function setNumberingValue(
  ctx: NumberingContext,
  opts: { mode: 'restart' | 'continue'; value?: number },
): boolean {
  if (!ctx.editor || !ctx.doc) return false
  const target = currentListTarget(ctx)
  if (!target) return false
  const { state, view } = ctx.editor
  const startIdx = state.selection.$from.index(0)
  const store = ctx.editor.storage.listNumbering as { defs: Map<string, NumberingDef> }
  // one transaction whether the item merges into the previous list, skips to a value, or both
  let tr = state.tr
  let sourceNumId = target.numId
  let sourceDef = target.def
  if (opts.mode === 'continue') {
    const prevNumId = previousListNumId(ctx.editor, target.numId)
    if (!prevNumId) return false
    tr = rewriteNumIdForward(tr, startIdx, target.numId, prevNumId)
    sourceNumId = prevNumId
    sourceDef = store.defs.get(prevNumId) ?? ctx.doc.parsed.numbering.get(prevNumId) ?? target.def
    if (opts.value === undefined) {
      view.dispatch(tr)
      ctx.setStatus(t('appNumberingContinued'))
      return true
    }
  }
  const value = Math.max(0, Math.floor(opts.value ?? 1))
  const numId = nextNumId(ctx)
  const restart = { numId, startOverrides: { [target.ilvl]: value } }
  ctx.withStoreUndo(() => {
    ctx.setPendingNumbering((p) => ({
      ...p,
      restartNums: [...p.restartNums, { ...restart, abstractNumId: sourceDef.abstractNumId }],
    }))
    overlayNumberingDef(ctx, { ...sourceDef, ...restart })
    view.dispatch(rewriteNumIdForward(tr, startIdx, sourceNumId, numId))
  })
  ctx.setStatus(t('appNumberingValueSet', { value: String(value) }))
  return true
}

/** the list dialogs' actions, as `docsDialogs.listActions` loads them */
export default {
  addPictureBullet,
  editListLevel,
  currentListValue,
  hasPreviousList,
  setNumberingValue,
}
