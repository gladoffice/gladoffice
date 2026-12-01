// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * List numbering actions: allocating numIds, new list definitions, restart /
 * continue numbering. Extracted from App.tsx; the App component passes a
 * NumberingContext built fresh per call so state never goes stale.
 */
import type { Editor } from '@tiptap/core'
import type { Transaction } from '@tiptap/pm/state'
import {
  computeListValues,
  customLevelFromNumberingLevel,
  numberingLevelFromCustom,
  type CustomNumberingLevel,
  type ListItemRef,
  type NumberingDef,
  type NumberingLevel,
} from '@gladoffice/docx-engine'
import {
  defaultListLevels,
  fallbackLevel,
  nextNumId as nextPendingNumId,
  pendingNumberingDefs,
  picBulletSrc as pendingPicBulletSrc,
  previousListNumId as previousListBefore,
  rewriteNumIdForward as rewriteNumIdForwardSteps,
  withLevelEdit,
} from '@gladoffice/docs-core/editor/pending-numbering'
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
  /** a level linked to a paragraph style also puts w:numPr on that style (Word writes both) */
  linkStyle?: (styleId: string, numId: string, ilvl: number) => void
}

function nextNumId(ctx: NumberingContext): string {
  return nextPendingNumId(
    ctx.doc?.parsed.numbering.keys() ?? [],
    ctx.pendingNumbering,
    ctx.numIdFloorRef,
  )
}

/** Instant display of editor markers: inject pending definitions into listNumbering storage (re-parsing takes over after save) */
function overlayNumberingDef(ctx: NumberingContext, def: NumberingDef): void {
  if (!ctx.editor) return
  const store = ctx.editor.storage.listNumbering as { defs: Map<string, NumberingDef> }
  store.defs = new Map(store.defs).set(def.numId, def)
}

/**
 * The marker overlay as a function of the file's definitions and the pending numbering
 * (docs/spec/docs-shared-agent.md, List numbering). The controller runs it whenever the
 * pending numbering changes, however it changed: an AI edit, Undo, Redo or a dialog.
 */
export function refreshNumberingOverlay(
  editor: Editor | null,
  parsed: ReadonlyMap<string, NumberingDef> | undefined,
  pending: PendingNumbering,
): void {
  if (!editor || editor.isDestroyed || !parsed) return
  const store = editor.storage.listNumbering as { defs: Map<string, NumberingDef> }
  const next = pendingNumberingDefs(parsed, pending)
  const same =
    store.defs.size === next.size &&
    [...next].every(([id, def]) => {
      const shown = store.defs.get(id)
      return shown === def || JSON.stringify(shown) === JSON.stringify(def)
    })
  if (same) return
  store.defs = next
  // the marker plugin recomputes when the defs table identity changes on the next transaction
  editor.view.dispatch(editor.state.tr)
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
function picBulletSrc(ctx: NumberingContext, id: number | undefined): string | undefined {
  return pendingPicBulletSrc(ctx.doc?.parsed.numbering ?? new Map(), ctx.pendingNumbering, id)
}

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
  ctx.setPendingNumbering((p) => withLevelEdit(p, target.def, ilvl, level))
  const store = ctx.editor.storage.listNumbering as { defs: Map<string, NumberingDef> }
  const overlay = numberingLevelFromCustom(level, picBulletSrc(ctx, level.picBulletId))
  const next = new Map(store.defs)
  for (const [id, def] of next) {
    if (def.abstractNumId !== abstractNumId) continue
    next.set(id, { ...def, levels: { ...def.levels, [ilvl]: overlay } })
  }
  store.defs = next
  if (level.pStyle) ctx.linkStyle?.(level.pStyle, target.numId, ilvl)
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

/** Right-click / gallery: move the caret's list items to a level (1-9 shown to the user as 0-8 here) */
export function changeListLevel(editor: Editor, ilvl: number): boolean {
  if (!editor.isActive('docListItem')) return false
  const next = Math.min(Math.max(ilvl, 0), 8)
  return editor.chain().focus().updateAttributes('docListItem', { ilvl: next }).run()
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
    tr = rewriteNumIdForwardSteps(tr, startIdx, target.numId, prevNumId)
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
  ctx.setPendingNumbering((p) => ({
    ...p,
    restartNums: [
      ...p.restartNums,
      { numId, abstractNumId: sourceDef.abstractNumId, startOverrides: { [target.ilvl]: value } },
    ],
  }))
  overlayNumberingDef(ctx, { ...sourceDef, numId, startOverrides: { [target.ilvl]: value } })
  view.dispatch(rewriteNumIdForwardSteps(tr, startIdx, sourceNumId, numId))
  ctx.setStatus(t('appNumberingValueSet', { value: String(value) }))
  return true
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
  if (match) {
    const numId = nextNumId(ctx)
    ctx.setPendingNumbering((p) => ({
      ...p,
      restartNums: [
        ...p.restartNums,
        { numId, abstractNumId: match.abstractNumId, startOverrides: { 0: 1 } },
      ],
    }))
    overlayNumberingDef(ctx, { ...match, numId, startOverrides: { 0: 1 } })
    return numId
  }
  return createNumberingDef(ctx, kind)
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
function previousListNumId(editor: Editor, curNumId: string): string | null {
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
  let numId: string
  if (def) {
    const ilvl = Number(attrs.ilvl) || 0
    numId = nextNumId(ctx)
    ctx.setPendingNumbering((p) => ({
      ...p,
      restartNums: [
        ...p.restartNums,
        { numId, abstractNumId: def.abstractNumId, startOverrides: { [ilvl]: 1 } },
      ],
    }))
    overlayNumberingDef(ctx, { ...def, numId, startOverrides: { [ilvl]: 1 } })
  } else {
    numId = createNumberingDef(ctx, (attrs.kind as 'bullet' | 'ordered') ?? 'ordered')
  }
  rewriteNumIdForward(ctx, String(oldNumId), numId)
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
 * document's list of their kind, or a new one. The fill joins the history event of the
 * edit that made the items: a separate event would be undone on its own and filled
 * again at once, so Undo (and the AI's Undo run) could never get past it.
 */
export function installListNumIdFill(
  editor: Editor,
  allocate: (kind: 'bullet' | 'ordered') => string | null,
): () => void {
  const fill = ({ transaction }: { transaction: Transaction }) => {
    const missing: Array<{ pos: number; attrs: Record<string, unknown> }> = []
    const reuse: Partial<Record<'bullet' | 'ordered', string>> = {}
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name !== 'docListItem') return
      const kind = (node.attrs.kind as 'bullet' | 'ordered') ?? 'bullet'
      if (node.attrs.numId !== null) {
        if (!reuse[kind]) reuse[kind] = String(node.attrs.numId)
        return
      }
      missing.push({ pos, attrs: node.attrs })
    })
    if (missing.length === 0) return
    const idOf: Partial<Record<'bullet' | 'ordered', string | null>> = {}
    let tr = editor.state.tr
    for (const item of missing) {
      const kind = (item.attrs.kind as 'bullet' | 'ordered') ?? 'bullet'
      if (!(kind in idOf)) idOf[kind] = reuse[kind] ?? allocate(kind)
      const numId = idOf[kind]
      if (numId) tr = tr.setNodeMarkup(item.pos, undefined, { ...item.attrs, numId })
    }
    if (tr.docChanged) editor.view.dispatch(tr.setMeta('appendedTransaction', transaction))
  }
  editor.on('update', fill)
  return () => {
    editor.off('update', fill)
  }
}
