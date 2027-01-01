// SPDX-License-Identifier: Apache-2.0
// Command search in the artboard editors: Design, Slides, Website & App and Video
// (docs/spec/command-search.md). The shared generic adapter reads every drawn control by its
// `data-command`; a closed menu, popover or panel is found by its opener, whose aliases name
// what it holds (aliases/artboard/en.ts). Shortcut-only and right-click-only commands come
// from the live shortcut list and context menu. Loaded on use from the quick-access group;
// Ctrl/⌘K opens it too (it replaced the design editor's Commands palette).
import {
  commandSelector,
  domSource,
  isShown,
  waitForElement,
  type CommandSearchSource,
  type SearchCommand,
} from '@gladoffice/ui/command-search'
import { resolveKind } from '../export/html/kind'
import { t } from '../i18n'
import { en } from '../i18n/en'
import { locale } from '../i18n/locale.svelte'
import { editor } from '../store/editorStore.svelte'
import { isVideo } from '../video/model'
import { elementItems, pageItems } from './canvas/contextMenu'
import { exportTiles, type FormatTile } from './dialogs/export-formats'
import { shortcutGroups } from './dialogs/shortcut-groups'
import { lazyParts } from './lazy-parts'
import { motionCategory } from '../animation/motion-category'
import { PANEL_COMMANDS, type PanelContext } from './panels/commands'
import { shownTabs } from './panels/tabs'
import { ui } from './uiState.svelte'

/** drawn controls that are no command of their own: the canvas, rows and tiles of lists */
const SKIP = [
  '[data-command^="canvas."]',
  // the website preview's drag handles on the canvas
  '[data-command^="responsive.preview."]',
  'input[type="file"]',
  // File › Connect a website… again: the search lists the File menu's row
  '[data-command="toolbar.top.Connect a website…"]',
  // the template library over the editor: its own search and choices
  '[data-command^="library."]',
  '[data-command="panel.text.font-combination"]',
  '[data-command="panel.uploads.insert"]',
  '[data-command="panel.uploads.Remove upload"]',
  '[data-command="panel.icons.insert"]',
  '[data-command="panel.design.option"]',
  '[data-command="panel.design.shade"]',
  '[data-command^="panel.layers."]',
].join(', ')

/** commands whose control removes something without asking first: no Run */
const DESTRUCTIVE = [
  'toolbar.context.Delete',
  'toolbar.page.Delete page',
  'toolbar.page.Delete scene',
  'panel.draw.Erase all ink on the slide',
  'responsive.frame.Remove auto layout',
  'panel.comments.Delete comment',
]

/** a name as compared: no context, no key, no trailing ellipsis */
const plain = (name: string) =>
  name
    .split('|')[0]!
    .replace(/\s*\([^()]*\)$/, '')
    .replace(/…$/, '')
    .trim()
    .toLowerCase()

/** Shortcut-only and right-click-only commands: the rows no drawn control has. */
function more(root: Element | null | undefined, panels: readonly SearchCommand[]): SearchCommand[] {
  const names = new Set([
    ...[...(root?.querySelectorAll<HTMLElement>('[data-command]') ?? [])]
      .filter(isShown)
      .map((el) => plain(el.getAttribute('aria-label') || el.title || el.textContent || '')),
    // a closed panel's control (the Draw panel's Eraser) is its key's command too
    ...panels.map((command) => plain(command.name)),
  ])
  const english = new Map(Object.keys(en).map((key) => [t(key), key.split('|')[0]!]))
  const add = (out: SearchCommand[], command: SearchCommand) => {
    if (names.has(plain(command.name))) return
    names.add(plain(command.name))
    const nameEn = english.get(command.name)
    out.push(nameEn && nameEn !== command.name ? { ...command, nameEn } : command)
  }
  const out: SearchCommand[] = []
  for (const group of shortcutGroups(resolveKind(editor.doc)))
    for (const [keys, label] of group.rows)
      // the search itself and the list's own key
      if (label !== 'Search commands' && label !== 'This list')
        add(out, {
          id: `shortcut.${label}`,
          name: t(label),
          path: [],
          shortcut: t(keys),
          place: 'shortcut',
        })
  // the slide list's own keys (PowerPoint's rail keys, PagesBar.svelte): a deck has no control
  // for the next and previous slide, so the keys are the commands
  if (resolveKind(editor.doc) === 'deck' && !editor.masterView)
    for (const [label, key] of [
      ['Previous page', 'PageUp'],
      ['Next page', 'PageDown'],
    ] as const)
      add(out, {
        id: `shortcut.${label}`,
        name: t(label),
        path: [],
        shortcut: key,
        place: 'shortcut',
      })
  for (const item of editor.selectedElements.length ? elementItems() : pageItems())
    if (typeof item === 'object' && 'label' in item)
      add(out, {
        id: `context.${english.get(item.label) ?? item.label}`,
        name: item.label,
        path: [],
        ...(item.shortcut ? { shortcut: item.shortcut } : {}),
        ...(item.disabled ? { disabled: true } : {}),
        place: 'context',
      })
  return out
}

/** a tile's command id: the tile's own `data-command` (ExportFormats.svelte) */
const exportId = (tile: FormatTile) =>
  tile.id === 'docx' ? 'dialog.export.docx' : `export.${tile.id}`

/**
 * The Export dialog's formats as entries "Export as <format>" while the dialog is closed
 * (command-search.md, Save as and export types); open, its tiles are drawn controls the generic
 * adapter reads, and `domSource` keeps the first of an id.
 */
function exportEntries(root: Element | null | undefined, toPptx: boolean): SearchCommand[] {
  const file = root?.querySelector('.gladoffice-file-menu-trigger')?.textContent?.trim() ?? ''
  const row = isVideo(editor.doc) ? t('Export video') : t('Export design')
  return exportTiles(resolveKind(editor.doc), isVideo(editor.doc), toPptx).map((tile) => {
    const name = t('Export as {format}', { format: t(tile.title) })
    const nameEn = en['Export as {format}'].replace('{format}', tile.title)
    return {
      id: exportId(tile),
      name,
      ...(nameEn === name ? {} : { nameEn }),
      path: [file, row],
      place: 'panel' as const,
      direct: true,
    }
  })
}

/**
 * Shows an "Export as <format>" entry: the Export dialog opens on that format (`ui.exportFormat`)
 * and its tile is the control; null for any other id.
 */
async function revealExport(id: string, toPptx: boolean): Promise<Element | null> {
  const tile = exportTiles(resolveKind(editor.doc), isVideo(editor.doc), toPptx).find(
    (candidate) => exportId(candidate) === id,
  )
  if (!tile) return null
  ui.exportFormat = tile.id
  ui.dialog = 'export'
  // the dialog loads when first shown
  return waitForElement(() => document.querySelector(commandSelector(id)), 10_000)
}

/**
 * The closed side panels' commands, from their list (panels/commands.ts; command-search.md,
 * Artboard side panels): nothing is drawn to read them. The open panel is read as drawn.
 */
function closedPanels(context: PanelContext): SearchCommand[] {
  const tabs = new Map(shownTabs().map((tab) => [tab.id, t(tab.label)]))
  return PANEL_COMMANDS.filter(
    (command) =>
      tabs.has(command.panel) &&
      command.panel !== editor.activePanel &&
      command.when?.(context) !== false,
  ).map((command) => {
    const key = typeof command.label === 'function' ? command.label(context) : command.label
    const name = t(key)
    // a key's context after "|" is no part of its English name
    const nameEn = key.split('|')[0]!
    return {
      id: command.id,
      name,
      ...(name === nameEn ? {} : { nameEn }),
      path: [tabs.get(command.panel)!],
      place: 'panel' as const,
    }
  })
}

/**
 * Shows a closed panel's command: its panel opens (on a phone its sheet, on that tab), and its
 * control is given back once drawn; null when its panel does not draw it now.
 */
async function revealInPanel(root: Element | null | undefined, id: string) {
  const command = PANEL_COMMANDS.find((entry) => entry.id === id)
  if (!command || !root) return null
  editor.activePanel = command.panel
  // the panel's part loads when it is first shown, and the panel open before may stand there
  // until then; once loaded, its control is there or not (a failed load says so itself)
  try {
    await lazyParts[command.panel]?.load()
  } catch {
    return null
  }
  const body = await waitForElement(() => root.querySelector('.panel-region .body > *'), 10_000)
  if (!body) return null
  return waitForElement(() => [...root.querySelectorAll(commandSelector(id))].find(isShown))
}

/**
 * The adapter for the artboard editor whose top bar (the File row) is `bar()`; `toPptx`: the
 * host writes PowerPoint (a tile of the Export dialog); `templateCategory`: the document's
 * template's gallery category, which sets what the Animate panel offers (motion-category.ts).
 */
export function source(context: {
  bar: () => HTMLElement | undefined
  toPptx: () => boolean
  templateCategory?: () => string | undefined
}): CommandSearchSource {
  const root = () => context.bar()?.closest('.gladoffice-artboard')
  return domSource({
    editor: 'artboard',
    root,
    dictionaries: () =>
      locale.current === 'en'
        ? []
        : [[Object.fromEntries(Object.keys(en).map((key) => [key, t(key)])), en]],
    noRun: DESTRUCTIVE,
    skip: SKIP,
    more: () => {
      const panels = closedPanels({
        motion: motionCategory(editor.doc, context.templateCategory?.()),
      })
      return [...panels, ...more(root(), panels), ...exportEntries(root(), context.toPptx())]
    },
    reveal: (id) =>
      id.startsWith('panel.') ? revealInPanel(root(), id) : revealExport(id, context.toPptx()),
  })
}
