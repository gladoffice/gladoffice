// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * The marker overlay as a function of the file's definitions and the pending numbering
 * (docs/spec/docs-shared-agent.md, List numbering), and a level rewrite of a definition.
 * Loaded on use, in `docs-text`: only a document with pending numbering (a dialog, an AI
 * list op, its Undo) needs it, and the list dialogs and the agent's list ops write through it.
 */
import type { Editor } from '@tiptap/core'
import {
  customLevelFromNumberingLevel,
  numberingLevelFromCustom,
  type CustomNumberingLevel,
  type NumberingDef,
} from '@gladoffice/docx-engine'
import {
  defaultListLevels,
  pendingNumberingDirty,
  picBulletSrc,
  type PendingNumbering,
} from './pending-numbering'

/**
 * The definitions the editor numbers with: the file's, then the pending new definitions
 * (abstractNum `pending-<numId>` until the save writes them), restarts (a new w:num over the
 * same abstractNum) and level edits (every w:num over that abstractNum changes, as in Word).
 * The file's map is never changed.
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
      abstractNumId: `pending-${d.numId}`,
      levels: Object.fromEntries(levels.map((l, i) => [i, level(l)])),
      startOverrides: {},
    })
  }
  for (const r of pending.restartNums) {
    const source = r.overrideNumId
      ? parsed.get(r.overrideNumId)
      : [...defs.values()].find((d) => d.abstractNumId === r.abstractNumId && !d.levelOverrides)
    if (source) defs.set(r.numId, { ...source, numId: r.numId, startOverrides: r.startOverrides })
  }
  for (const edit of pending.levelEdits)
    for (const [id, def] of defs)
      if (def.abstractNumId === edit.abstractNumId)
        defs.set(id, { ...def, levels: { ...def.levels, [edit.ilvl]: level(edit.level) } })
  return defs
}

/** A level a definition does not have yet: decimal, one indent step deeper */
export const fallbackLevel = (ilvl: number): CustomNumberingLevel => ({
  numFmt: 'decimal',
  lvlText: `%${ilvl + 1}.`,
  indentLeft: 720 * (ilvl + 1),
  hanging: 360,
})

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

/**
 * Puts the derived overlay into the editor's storage and repaints the markers when it differs
 * from what the editor shows. The controller runs it whenever the pending numbering changes,
 * however it changed: an AI edit, Undo, Redo or a dialog.
 */
export function refreshNumberingOverlay(
  editor: Editor | null,
  parsed: ReadonlyMap<string, NumberingDef> | undefined,
  pending: PendingNumbering,
): void {
  if (!editor || editor.isDestroyed || !parsed) return
  const store = editor.storage.listNumbering as { defs: Map<string, NumberingDef> }
  // nothing pending: the file's own table again, so the controller has nothing more to load
  const next = pendingNumberingDirty(pending)
    ? pendingNumberingDefs(parsed, pending)
    : (parsed as Map<string, NumberingDef>)
  const same =
    store.defs.size === next.size &&
    [...next].every(([id, def]) => {
      const shown = store.defs.get(id)
      return shown === def || JSON.stringify(shown) === JSON.stringify(def)
    })
  if (same && (store.defs === next || next !== parsed)) return
  store.defs = next
  // the marker plugin recomputes when the defs table identity changes on the next transaction
  editor.view.dispatch(editor.state.tr)
}
