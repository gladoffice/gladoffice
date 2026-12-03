// SPDX-License-Identifier: Apache-2.0
// The Keyboard shortcuts list's groups, each row [the keys' dictionary key, the action's],
// grouped as the menus and the tool rail are (docs/spec/svg-editor.md, Shortcut labels). The
// dialog (ShortcutsModal.svelte), the command search (src/command-search.ts) and Help's
// keyboard page (shortcut-list.ts) read them.
import { platformShortcuts, type Lang } from '@gladoffice/i18n'
import { COMMAND_SEARCH_KEYS } from '@gladoffice/ui/command-search/button'
import { REGION_KEYS } from '@gladoffice/ui/region-keys'
import type { ShortcutGroup } from '@gladoffice/ui/shortcut-types'

export const GROUPS = [
  {
    labelKey: 'shortcuts.group.tools',
    rows: [
      ['shortcuts.keys.select', 'shortcuts.selectTool'],
      ['shortcuts.keys.node', 'shortcuts.nodeTool'],
      ['shortcuts.keys.rectangle', 'shortcuts.rectangleTool'],
      ['shortcuts.keys.ellipse', 'shortcuts.ellipseTool'],
      ['shortcuts.keys.line', 'shortcuts.lineTool'],
      ['shortcuts.keys.polygon', 'shortcuts.polygonTool'],
      ['shortcuts.keys.pen', 'shortcuts.penTool'],
      ['shortcuts.keys.text', 'shortcuts.textTool'],
      ['bones.toolKey', 'bones.toolShortcut'],
      ['shortcuts.keys.hand', 'shortcuts.handTool'],
      ['shortcuts.keys.zoomTool', 'shortcuts.zoomTool'],
    ],
  },
  {
    labelKey: 'shortcuts.group.edit',
    rows: [
      ['shortcuts.keys.undo', 'shortcuts.undo'],
      ['shortcuts.keys.redo', 'shortcuts.redo'],
      ['shortcuts.keys.redoY', 'shortcuts.redo'],
      ['shortcuts.keys.save', 'shortcuts.save'],
      ['shortcuts.keys.saveAs', 'shortcuts.saveAs'],
      ['shortcuts.keys.cut', 'shortcuts.cut'],
      ['shortcuts.keys.copy', 'shortcuts.copy'],
      ['shortcuts.keys.paste', 'shortcuts.paste'],
      ['shortcuts.keys.duplicate', 'shortcuts.duplicate'],
      ['shortcuts.keys.group', 'shortcuts.group'],
      ['shortcuts.keys.ungroup', 'shortcuts.ungroup'],
      ['shortcuts.keys.delete', 'shortcuts.delete'],
      ['shortcuts.keys.selectAll', 'shortcuts.selectAll'],
      ['shortcuts.keys.escape', 'shortcuts.escape'],
      ['shortcuts.keys.nudge', 'shortcuts.nudge'],
      ['shortcuts.keys.bringForward', 'shortcuts.bringForward'],
      ['shortcuts.keys.sendBackward', 'shortcuts.sendBackward'],
      ['shortcuts.keys.bringToFront', 'shortcuts.bringToFront'],
      ['shortcuts.keys.sendToBack', 'shortcuts.sendToBack'],
      ['shortcuts.keys.convertToPath', 'shortcuts.convertToPath'],
      ['shortcuts.keys.constrain', 'shortcuts.constrain'],
      ['shortcuts.keys.constrainMove', 'shortcuts.constrainMove'],
      ['shortcuts.keys.duplicateDrag', 'shortcuts.duplicateDrag'],
      ['shortcuts.keys.suspendSnap', 'shortcuts.suspendSnap'],
      ['shortcuts.keys.toggleSelection', 'shortcuts.toggleSelection'],
    ],
  },
  {
    labelKey: 'shortcuts.group.view',
    rows: [
      ['shortcuts.keys.toggleMode', 'shortcuts.toggleMode'],
      ['shortcuts.keys.onionSkin', 'shortcuts.onionSkin'],
      ['shortcuts.keys.zoomIn', 'shortcuts.zoomIn'],
      ['shortcuts.keys.zoomOut', 'shortcuts.zoomOut'],
      ['shortcuts.keys.zoomFit', 'shortcuts.zoomFit'],
      ['shortcuts.keys.zoomActual', 'shortcuts.zoomActual'],
      ['shortcuts.keys.zoom', 'shortcuts.zoom'],
      ['shortcuts.keys.wheelPan', 'shortcuts.wheelPan'],
      ['shortcuts.keys.panCanvas', 'shortcuts.panCanvas'],
      ['shortcuts.keys.open', 'shortcuts.open'],
    ],
  },
  {
    labelKey: 'shortcuts.group.timeline',
    rows: [
      ['shortcuts.keys.playPause', 'shortcuts.playPause'],
      ['shortcuts.keys.previousFrame', 'shortcuts.previousFrame'],
      ['shortcuts.keys.nextFrame', 'shortcuts.nextFrame'],
      ['shortcuts.keys.start', 'shortcuts.start'],
      ['shortcuts.keys.end', 'shortcuts.end'],
      ['shortcuts.keys.horizontalScroll', 'shortcuts.horizontalScroll'],
      ['shortcuts.keys.bypassSnap', 'shortcuts.bypassSnap'],
    ],
  },
  {
    labelKey: 'shortcuts.group.path',
    rows: [
      ['shortcuts.keys.finishPath', 'shortcuts.finishPath'],
      ['shortcuts.keys.removeLastPoint', 'shortcuts.removeLastPoint'],
      ['shortcuts.keys.insertAnchor', 'shortcuts.insertAnchor'],
      ['shortcuts.keys.deleteAnchors', 'shortcuts.deleteAnchors'],
      ['shortcuts.keys.nudgeAnchors', 'shortcuts.nudgeAnchors'],
      ['shortcuts.keys.selectAllAnchors', 'shortcuts.selectAllAnchors'],
      ['shortcuts.keys.freeHandle', 'shortcuts.freeHandle'],
    ],
  },
] as const

/**
 * The list's groups through the editor's translator `t` in `lang`: each row's keys come from
 * the dictionary too, in the system's form, and the View group ends with the command search's
 * key (docs/spec/command-search.md, Keys) and the shell's F6 (docs/spec/accessibility.md, No
 * trap).
 */
export function shortcutGroups(t: (key: string) => string, lang: Lang): ShortcutGroup[] {
  return GROUPS.map((group) => ({
    title: t(group.labelKey),
    rows: [
      ...group.rows.map(([shortcut, action]) => ({
        label: t(action),
        keys: [platformShortcuts(t(shortcut), lang)],
      })),
      ...(group.labelKey === 'shortcuts.group.view'
        ? [
            {
              label: t('shortcuts.searchCommands'),
              keys: [platformShortcuts(COMMAND_SEARCH_KEYS, lang)],
            },
            {
              id: 'regions',
              label: t('shortcuts.regions'),
              keys: REGION_KEYS.map((keys) => platformShortcuts(keys, lang)),
            },
          ]
        : []),
    ],
  }))
}
