// SPDX-License-Identifier: Apache-2.0
// SVG Vector's command search (docs/spec/command-search.md, The index and the adapters): the
// shared generic adapter over the editor's root, its Edit and View menus and its dictionary,
// with the Keyboard shortcuts list's key-only rows. Loaded when the search first opens.
import { canEncodeWebpFrames } from '@gladoffice/artboard/export/video/webp-probe'
import { normalizeLang, platformShortcuts } from '@gladoffice/i18n'
import {
  commandSelector,
  domSource,
  waitForElement,
  type CommandSearchSource,
  type SearchCommand,
} from '@gladoffice/ui/command-search'
import {
  FORMAT_DETAILS,
  FORMATS,
  MEDIA_FORMATS,
  exportCommand,
} from './components/ExportDialog/formats'
import { menusIn } from './components/MenuBar/menus'
// the tab's own rule; the exporters it names load only when used
import { isAnimated } from './io/dialog-export'
import { GROUPS } from './components/ShortcutsModal/groups'
import { getLocaleMap } from './i18n'
import type { Editor } from './store/editor.svelte'

/**
 * The Export dialog's tabs as entries while it is closed (command-search.md, Save as and export
 * types); open, its tabs are drawn controls the generic adapter reads.
 */
async function exportEntries(
  editor: Editor,
  root: Element | null | undefined,
): Promise<SearchCommand[]> {
  if (editor.view.exportOpen) return []
  const file = root?.querySelector('.gladoffice-file-menu-trigger')?.textContent?.trim() ?? ''
  const animated = isAnimated(editor.document.project)
  // the dialog's own check: no Animated WebP tab where the canvas writes no WebP
  const webp = await canEncodeWebpFrames()
  return FORMATS.filter((format) => format !== 'webp' || webp).map((format) => {
    const key = FORMAT_DETAILS[format].labelKey
    const name = editor.t(key)
    const nameEn = getLocaleMap('en')![key]!
    return {
      id: exportCommand(format),
      name,
      ...(nameEn === name ? {} : { nameEn }),
      path: [file, editor.t('menu.file.export')],
      place: 'panel' as const,
      direct: true,
      ...(MEDIA_FORMATS.has(format) && !animated ? { disabled: true } : {}),
    }
  })
}

/** Shows an Export tab's entry: the dialog opens on that tab, which is the control. */
function revealExport(editor: Editor, id: string): Promise<Element | null> | null {
  const format = FORMATS.find((candidate) => exportCommand(candidate) === id)
  if (!format) return null
  if (!editor.view.exportOpen) {
    editor.view.exportFormat = format
    editor.view.exportOpen = true
  }
  // the dialog loads when first shown
  return waitForElement(() => document.querySelector(commandSelector(id)), 10_000)
}

/** The adapter for `editor`, whose File row is `header`. */
export function source(editor: Editor, header: HTMLElement): CommandSearchSource {
  const root = () => header.closest('.gladoffice-svg')
  return domSource({
    editor: 'svg',
    root,
    menus: () => [{ bar: '.menu-bar .gladoffice-menubar', menus: menusIn(editor) }],
    dictionaries: () => {
      const english = getLocaleMap('en')!
      return [[getLocaleMap(editor.locale) ?? english, english]]
    },
    // Edit › Delete removes the selection without asking
    noRun: ['svg.edit.delete'],
    // Zoom is a menu button: its menu's Zoom in and Zoom out are the commands (docs/spec/
    // command-search.md, Menu buttons' rows; editors.md, View tools)
    menuRows: () => {
      const row = (id: string, name: string) => ({
        id,
        name,
        path: [editor.t('shortcuts.zoomTool')],
        place: 'toolbar' as const,
        direct: true,
      })
      return [
        {
          opener: '[data-view-tool="zoom"]',
          commands: [
            row('svg.zoomTool.in', editor.t('canvas.zoomIn')),
            row('svg.zoomTool.out', editor.t('canvas.zoomOut')),
          ],
        },
      ]
    },
    // the shortcuts list's rows that no menu row or drawn control shows (same key or name)
    more: async () => {
      const shown = new Set<string>()
      for (const menu of menusIn(editor))
        for (const row of menu.entries?.() ?? [])
          if (row !== 'separator')
            shown.add(row.label).add(('shortcut' in row && row.shortcut) || '')
      // a menu button's key too (Zoom's): its rows are the commands, the key is shown on it
      for (const control of root()?.querySelectorAll('[data-command], [aria-haspopup="menu"]') ??
        [])
        shown.add(/\(([^()]+)\)$/.exec(control.getAttribute('title') ?? '')?.[1] ?? '')
      for (const key of root()?.querySelectorAll('.gladoffice-file-menu-key') ?? [])
        shown.add(key.textContent?.trim() ?? '')
      const t = editor.t
      const keys = GROUPS.flatMap((group) =>
        group.rows
          .filter(
            ([key, label]) =>
              !shown.has(platformShortcuts(t(key), normalizeLang(editor.locale))) &&
              !shown.has(t(label)),
          )
          .map(([key, label]) => ({
            id: `svg.key.${key.slice(key.lastIndexOf('.') + 1)}`,
            name: t(label),
            path: [],
            shortcut: platformShortcuts(t(key), normalizeLang(editor.locale)),
            place: 'shortcut' as const,
          })),
      )
      return [...keys, ...(await exportEntries(editor, root()))]
    },
    reveal: (id) => revealExport(editor, id),
  })
}
