import { findElement, useEditor } from '../../store/editorStore'
import { tr } from '../../i18n'
import { showContextMenu, type MenuItem } from '../overlays'
import { copyStyleAction, deletePageWithUndo, deleteWithUndo, pasteStyleAction } from '../actions'
import { useUi } from '../uiState'
import { pickAndFillImage } from './PlaceholderUpload'

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
const MOD = isMac ? '⌘' : 'Ctrl+'
const ALT = isMac ? '⌥' : 'Alt+'
const SHIFT = isMac ? '⇧' : 'Shift+'

/** Right-click menu for the canvas: element actions, or page actions on empty space. */
export function openCanvasMenu(x: number, y: number, targetId: string | null) {
  const s = useEditor.getState()
  const page = s.doc.pages[s.pageIndex]

  if (targetId && !s.selection.includes(targetId)) s.select([targetId])
  const ids = targetId ? useEditor.getState().selection : []
  const els = ids.map((id) => findElement(page, id)).filter((e) => !!e)

  if (!els.length) {
    showContextMenu(x, y, pageItems())
    return
  }

  const single = els.length === 1 ? els[0] : null
  const locked = els.some((e) => e.locked)
  const store = useEditor.getState

  const items: MenuItem[] = []
  if (single?.type === 'text' && !locked)
    items.push({ label: tr('Edit text'), onClick: () => store().startTextEdit(single.id) })
  if (single?.type === 'image' && !locked) {
    if (single.src && !single.generated)
      items.push({ label: tr('Crop image'), onClick: () => store().startCrop(single.id) })
    if (!single.generated)
      items.push({
        label: single.src ? tr('Replace image') : tr('Upload image'),
        onClick: () => void pickAndFillImage(single.id),
      })
  }
  items.push(
    'divider',
    { label: tr('Copy'), shortcut: `${MOD}C`, onClick: () => store().copySelection() },
    {
      label: tr('Cut'),
      shortcut: `${MOD}X`,
      disabled: locked,
      onClick: () => store().cutSelection(),
    },
    { label: tr('Paste'), shortcut: `${MOD}V`, onClick: () => store().paste() },
    {
      label: tr('Duplicate'),
      shortcut: `${MOD}D`,
      onClick: () => store().duplicateSelection(),
    },
    'divider',
    { label: tr('Copy style'), shortcut: `${MOD}${ALT}C`, onClick: copyStyleAction },
    {
      label: tr('Paste style'),
      shortcut: `${MOD}${ALT}V`,
      disabled: !s.copiedStyle || locked,
      onClick: pasteStyleAction,
    },
    'divider',
    {
      label: tr('Bring to front'),
      shortcut: `${MOD}${SHIFT}]`,
      onClick: () => store().reorderElements(ids, 'front'),
    },
    {
      label: tr('Bring forward'),
      shortcut: `${MOD}]`,
      onClick: () => store().reorderElements(ids, 'forward'),
    },
    {
      label: tr('Send backward'),
      shortcut: `${MOD}[`,
      onClick: () => store().reorderElements(ids, 'backward'),
    },
    {
      label: tr('Send to back'),
      shortcut: `${MOD}${SHIFT}[`,
      onClick: () => store().reorderElements(ids, 'back'),
    },
    'divider',
  )
  if (!locked) {
    items.push({
      label: single ? tr('Center on page') : tr('Align centers'),
      onClick: () => {
        store().alignSelection('centerH')
        store().alignSelection('centerV')
      },
    })
  }
  if (els.length > 1)
    items.push({ label: tr('Group'), shortcut: `${MOD}G`, onClick: () => store().groupSelection() })
  if (single?.type === 'group')
    items.push({
      label: tr('Ungroup'),
      shortcut: `${MOD}${SHIFT}G`,
      onClick: () => store().ungroupSelection(),
    })
  items.push(
    locked
      ? { label: tr('Unlock'), onClick: () => store().updateElements(ids, { locked: false }) }
      : { label: tr('Lock'), onClick: () => store().updateElements(ids, { locked: true }) },
    'divider',
    {
      label: tr('Delete'),
      shortcut: isMac ? '⌫' : 'Del',
      danger: true,
      disabled: locked,
      onClick: () => deleteWithUndo(ids),
    },
  )
  showContextMenu(x, y, items)
}

function pageItems(): MenuItem[] {
  const store = useEditor.getState
  const s = store()
  const ui = useUi.getState()
  return [
    { label: tr('Paste'), shortcut: `${MOD}V`, onClick: () => store().paste() },
    { label: tr('Select all'), shortcut: `${MOD}A`, onClick: () => store().selectAll() },
    'divider',
    { label: tr('Add page'), onClick: () => store().addPage() },
    { label: tr('Duplicate page'), onClick: () => store().duplicatePage(s.pageIndex) },
    {
      label: tr('Delete page'),
      danger: true,
      disabled: s.doc.pages.length <= 1,
      onClick: () => deletePageWithUndo(store().pageIndex),
    },
    'divider',
    { label: tr('Resize design'), onClick: () => ui.openDialog('resize') },
    { label: tr('Present'), shortcut: `${MOD}${ALT}P`, onClick: () => ui.setPresenting(true) },
    { label: tr('All commands…'), shortcut: `${MOD}K`, onClick: () => ui.openDialog('commands') },
  ]
}
