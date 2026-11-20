// SPDX-License-Identifier: Apache-2.0
// Command search in the artboard editors: Design, Slides, Website & App and Video
// (docs/spec/command-search.md). The shared generic adapter reads every drawn control by its
// `data-command`; a closed menu, popover or panel is found by its opener, whose aliases name
// what it holds (aliases/artboard/en.ts). Shortcut-only and right-click-only commands come
// from the live shortcut list and context menu. Loaded on use from the quick-access group;
// Ctrl/⌘K opens it too (it replaced the design editor's Commands palette).
import {
  domSource,
  isShown,
  type CommandSearchSource,
  type SearchCommand,
} from '@gladoffice/ui/command-search'
import { resolveKind } from '../export/html/kind'
import { t } from '../i18n'
import { en } from '../i18n/en'
import { locale } from '../i18n/locale.svelte'
import { editor } from '../store/editorStore.svelte'
import { elementItems, pageItems } from './canvas/contextMenu'
import { shortcutGroups } from './dialogs/shortcut-groups'

/** drawn controls that are no command of their own: the canvas, rows and tiles of lists */
const SKIP = [
  '[data-command^="canvas."]',
  // the website preview's drag handles on the canvas
  '[data-command^="responsive.preview."]',
  'input[type="file"]',
  '[data-command="panel.templates.apply"]',
  '[data-command="panel.text.font-combination"]',
  '[data-command="panel.uploads.insert"]',
  '[data-command="panel.uploads.Remove upload"]',
  '[data-command="panel.icons.insert"]',
  '[data-command^="panel.layers."]',
].join(', ')

/** commands whose control removes something without asking first: no Run */
const DESTRUCTIVE = [
  'toolbar.context.Delete',
  'toolbar.page.Delete page',
  'toolbar.page.Delete scene',
  'panel.draw.Erase all ink on the slide',
  'responsive.frame.Remove auto layout',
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
function more(root: Element | null | undefined): SearchCommand[] {
  const names = new Set(
    [...(root?.querySelectorAll<HTMLElement>('[data-command]') ?? [])]
      .filter(isShown)
      .map((el) => plain(el.getAttribute('aria-label') || el.title || el.textContent || '')),
  )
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

/** The adapter for the artboard editor whose top bar (the File row) is `bar()`. */
export function source(context: { bar: () => HTMLElement | undefined }): CommandSearchSource {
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
    more: () => more(root()),
  })
}
