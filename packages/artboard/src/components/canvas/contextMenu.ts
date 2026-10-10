// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
import { editor } from '../../store/editorStore.svelte'
import { t } from '../../i18n'
import { showContextMenu, type MenuItem } from '../overlays.svelte'
import { copyStyleAction, deletePageWithUndo, deleteWithUndo, pasteStyleAction } from '../actions'
import { ui } from '../uiState.svelte'
import { pickAndFillImage } from './placeholders'
import { tableMenuItems } from './tableCommands'

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
const MOD = isMac ? '⌘' : 'Ctrl+'
const ALT = isMac ? '⌥' : 'Alt+'
const SHIFT = isMac ? '⇧' : 'Shift+'

/** Right-click menu for the canvas: element actions, or page actions on empty space. */
export function openCanvasMenu(x: number, y: number, targetId: string | null) {
  if (targetId && !editor.selection.includes(targetId)) editor.select([targetId])
  const ids = targetId ? editor.selection : []
  const els = targetId ? editor.selectedElements : []

  if (!els.length) {
    showContextMenu(x, y, pageItems())
    return
  }

  const single = els.length === 1 ? els[0] : null
  const locked = els.some((e) => e.locked)
  const items: MenuItem[] = []
  if (single?.type === 'table' && !locked) items.push(...tableMenuItems(single))
  if (single?.type === 'text' && !locked)
    items.push({ label: t('Edit text'), onClick: () => editor.startTextEdit(single.id) })
  if (single?.type === 'image' && !locked) {
    if (single.src && !single.generated)
      items.push({ label: t('Crop image'), onClick: () => editor.startCrop(single.id) })
    if (!single.generated)
      items.push({
        label: single.src ? t('Replace image') : t('Upload image'),
        onClick: () => void pickAndFillImage(single.id),
      })
  }
  items.push(
    'divider',
    { label: t('Copy'), shortcut: `${MOD}C`, onClick: () => editor.copySelection() },
    {
      label: t('Cut'),
      shortcut: `${MOD}X`,
      disabled: locked,
      onClick: () => editor.cutSelection(),
    },
    { label: t('Paste'), shortcut: `${MOD}V`, onClick: () => editor.paste() },
    {
      label: t('Duplicate'),
      shortcut: `${MOD}D`,
      onClick: () => editor.duplicateSelection(),
    },
    'divider',
    { label: t('Copy style'), shortcut: `${MOD}${ALT}C`, onClick: copyStyleAction },
    {
      label: t('Paste style'),
      shortcut: `${MOD}${ALT}V`,
      disabled: !editor.copiedStyle || locked,
      onClick: pasteStyleAction,
    },
    'divider',
    {
      label: t('Bring to front'),
      shortcut: `${MOD}${SHIFT}]`,
      onClick: () => editor.reorderElements(ids, 'front'),
    },
    {
      label: t('Bring forward'),
      shortcut: `${MOD}]`,
      onClick: () => editor.reorderElements(ids, 'forward'),
    },
    {
      label: t('Send backward'),
      shortcut: `${MOD}[`,
      onClick: () => editor.reorderElements(ids, 'backward'),
    },
    {
      label: t('Send to back'),
      shortcut: `${MOD}${SHIFT}[`,
      onClick: () => editor.reorderElements(ids, 'back'),
    },
    'divider',
  )
  if (!locked) {
    items.push({
      label: single ? t('Center on page') : t('Align centers'),
      onClick: () => {
        editor.alignSelection('centerH')
        editor.alignSelection('centerV')
      },
    })
  }
  if (els.length > 1)
    items.push({ label: t('Group'), shortcut: `${MOD}G`, onClick: () => editor.groupSelection() })
  if (single?.type === 'group')
    items.push({
      label: t('Ungroup'),
      shortcut: `${MOD}${SHIFT}G`,
      onClick: () => editor.ungroupSelection(),
    })
  items.push(
    locked
      ? { label: t('Unlock'), onClick: () => editor.updateElements(ids, { locked: false }) }
      : { label: t('Lock'), onClick: () => editor.updateElements(ids, { locked: true }) },
    'divider',
    {
      label: t('Delete'),
      shortcut: isMac ? '⌫' : 'Del',
      danger: true,
      disabled: locked,
      onClick: () => deleteWithUndo(ids),
    },
  )
  showContextMenu(x, y, items)
}

function pageItems(): MenuItem[] {
  return [
    { label: t('Paste'), shortcut: `${MOD}V`, onClick: () => editor.paste() },
    { label: t('Select all'), shortcut: `${MOD}A`, onClick: () => editor.selectAll() },
    'divider',
    { label: t('Add page'), onClick: () => editor.addPage() },
    { label: t('Duplicate page'), onClick: () => editor.duplicatePage(editor.pageIndex) },
    {
      label: t('Delete page'),
      danger: true,
      disabled: editor.doc.pages.length <= 1,
      onClick: () => deletePageWithUndo(editor.pageIndex),
    },
    'divider',
    { label: t('Resize design'), onClick: () => (ui.dialog = 'resize') },
    { label: t('Present'), shortcut: `${MOD}${ALT}P`, onClick: () => (ui.presenting = true) },
    { label: t('All commands…'), shortcut: `${MOD}K`, onClick: () => (ui.dialog = 'commands') },
  ]
}
