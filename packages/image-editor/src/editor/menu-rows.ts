// SPDX-License-Identifier: Apache-2.0
/**
 * The rows of the Edit, Select, Image and Filter menus beside File (docs/spec/image-editor.md,
 * Menus beside File), as the shared menu bar's entries. The bar's buttons draw at once; this
 * module loads when the bar is first pointed at or focused, or a menu opens (Budgets).
 */
import { IS_MAC } from '@gladoffice/i18n'
import type { MenuBarAction, MenuBarEntry } from '@gladoffice/ui/svelte/MenuBar.svelte'
import type { Key } from '../i18n'
import { rotateAngleRow } from '../rotate/row'
import type { CommandDef } from '../tools/context'
import { formatCombo } from '../keys'
import { contentAwareFill, copyFromMenu, fitCanvas, pasteFromMenu, removeBackground, turnImage } from './actions'
import { ocrText } from '../ocr/strings.svelte'
import { redo, settle, undo } from './commands'
import { runCommand } from './context'
import { deselect, invert, reselect, selectAll } from './select'
import type { EditorState } from './state.svelte'

/** Select › Feather, the row with its radius field */
export { default as FeatherRow } from './FeatherRow.svelte'

/** Recognise text's dialog beside the canvas (src/ocr/), loaded when the row is chosen */
async function recogniseText(ed: EditorState) {
  settle(ed)
  const { default: dialog } = await import('../ocr/OcrDialog.svelte')
  ed.ctx.dialog(dialog, { style: { font: ed.font, bold: ed.bold, color: ed.colors.foreground } })
}

type BarMenu = 'edit' | 'select' | 'image' | 'filter'

type Row = { id: string; label: string; keys?: string; run: () => void; disabled?: boolean; mark?: string }
type Section = Row[]

const commandRow = (ed: EditorState, command: CommandDef): Row => ({
  id: command.id,
  label: command.dialog ? `${ed.t(command.name)}…` : ed.t(command.name),
  keys: command.shortcut?.[0] ? formatCombo(command.shortcut[0], IS_MAC) : '',
  run: () => runCommand(ed, command),
  disabled: ed.commandsOff.has(command.id),
  mark: `data-pe-command-${command.id}`,
})
/** the packs' commands for a menu, one section for each pack */
const packSections = (ed: EditorState, id: BarMenu): Section[] =>
  ed.added.map((pack) => pack.commands.filter((c) => c.menu === id).map((c) => commandRow(ed, c)))

/**
 * Fit canvas to content right under Canvas size…, in the size pack's group (owner decision,
 * 2026-11-20); a group of its own when no pack brings Canvas size…
 */
function withFitCanvas(ed: EditorState, packs: Section[]): Section[] {
  const fit: Row = { id: 'fit-canvas', label: ed.t('fitCanvas'), run: () => void fitCanvas(ed), disabled: ed.busy, mark: 'data-pe-fit-canvas' }
  const sized = packs.findIndex((section) => section.some((row) => row.id === 'canvasSize'))
  if (sized < 0) return [...packs, [fit]]
  return packs.map((section, at) =>
    at === sized ? section.flatMap((row) => (row.id === 'canvasSize' ? [row, fit] : [row])) : section,
  )
}

function sections(ed: EditorState, id: BarMenu, canUndo: boolean, canRedo: boolean): Section[] {
  const turn = (id: string, label: Key, way: Parameters<typeof turnImage>[1], mark: string): Row => ({
    id,
    label: ed.t(label),
    run: () => void turnImage(ed, way),
    disabled: ed.busy,
    mark,
  })
  const all: Section[] =
    id === 'edit'
      ? [
          [
            { id: 'undo', label: ed.t('undo'), keys: ed.keyHint('undo'), run: () => undo(ed), disabled: !canUndo, mark: 'data-pe-undo' },
            { id: 'redo', label: ed.t('redo'), keys: ed.keyHint('redo'), run: () => redo(ed), disabled: !canRedo, mark: 'data-pe-redo' },
          ],
          [
            { id: 'cut', label: ed.t('cut'), keys: ed.keyHint('cut'), run: () => copyFromMenu(ed, true), mark: 'data-pe-cut' },
            { id: 'copy', label: ed.t('copy'), keys: ed.keyHint('copy'), run: () => copyFromMenu(ed, false), mark: 'data-pe-copy' },
            { id: 'paste', label: ed.t('paste'), keys: ed.keyHint('paste'), run: () => void pasteFromMenu(ed), mark: 'data-pe-paste' },
          ],
        ]
      : id === 'select'
        ? [
            [
              { id: 'select-all', label: ed.t('selectAll'), keys: ed.keyHint('selectAll'), run: () => selectAll(ed) },
              { id: 'deselect', label: ed.t('deselect'), keys: ed.keyHint('deselect'), run: () => deselect(ed), disabled: !ed.hasSelection },
              { id: 'reselect', label: ed.t('reselect'), keys: ed.keyHint('reselect'), run: () => reselect(ed), disabled: !ed.dropped },
              { id: 'invert', label: ed.t('invert'), keys: ed.keyHint('invert'), run: () => invert(ed), mark: 'data-pe-invert' },
            ],
            [
              {
                id: 'content-aware-fill',
                label: ed.t('contentAwareFill'),
                run: () => void contentAwareFill(ed),
                disabled: ed.busy || !ed.hasSelection,
                mark: 'data-pe-menu-fill',
              },
              ...packSections(ed, 'select').flat(),
            ],
          ]
        : id === 'image'
          ? [
              ...withFitCanvas(ed, packSections(ed, 'image')),
              [
                turn('rotate-left', 'rotateLeft', 'left', 'data-pe-rotate-left'),
                turn('rotate-right', 'rotateRight', 'right', 'data-pe-rotate-right'),
                turn('rotate-180', 'rotate180', 'half', 'data-pe-rotate-180'),
                rotateAngleRow(ed),
                turn('flip-horizontal', 'flipH', 'flipH', 'data-pe-flip-image-h'),
                turn('flip-vertical', 'flipV', 'flipV', 'data-pe-flip-image-v'),
              ],
              [
                {
                  id: 'remove-background',
                  label: `${ed.t('removeBackground')}…`,
                  run: () => void removeBackground(ed),
                  disabled: ed.busy,
                  mark: 'data-pe-remove-background',
                },
                {
                  id: 'recognise-text',
                  label: `${ocrText(ed.code, 'ocrMenu')}…`,
                  run: () => void recogniseText(ed),
                  disabled: ed.busy,
                  mark: 'data-pe-recognise-text',
                },
              ],
            ]
          : packSections(ed, id)
  return all.filter((section) => section.length)
}

/** a menu's rows as the shared menu bar's entries, its groups parted by separators */
export function entries(ed: EditorState, id: BarMenu, canUndo: boolean, canRedo: boolean): MenuBarEntry[] {
  return sections(ed, id, canUndo, canRedo).flatMap((section, at) => [
    ...(at ? (['separator'] as const) : []),
    ...section.map(
      (row): MenuBarAction => ({
        label: row.label,
        shortcut: row.keys || undefined,
        disabled: row.disabled,
        command: `image.${id}.${row.id}`,
        attrs: row.mark ? { [row.mark]: '' } : undefined,
        run: row.run,
      }),
    ),
  ])
}
