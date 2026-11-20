// SPDX-License-Identifier: Apache-2.0
// The picture editor's command search (docs/spec/command-search.md, The index and the
// adapters): the shared generic adapter over what the editor draws and its menus' models;
// here only what it does not draw now (a group's other tools, the tools' modes, New adjustment
// layer's rows, the keys with no control) and how to show those. Loaded on use.
import { IS_MAC } from '@gladoffice/i18n'
import { domSource, waitForElement, type CommandSearchSource, type SearchCommand } from '@gladoffice/ui/command-search'
import { en, type Key } from '../i18n'
import { formatCombo, shownKeys } from '../keys'
import { lateText } from '../late/strings.svelte'
import { en as lateEn } from '../late/locales/en'
import { barMenus } from './HeadMenus.svelte'
import { entries } from './menu-rows'
import { canStep, choose, editing } from './commands'
import { closePopups } from './popups'
import type { EditorState } from './state.svelte'

/** the adapter for the editor whose state is `ed` */
export function source(ed: EditorState): CommandSearchSource {
  const $ = (selector: string) => ed.root?.querySelector<HTMLElement>(selector)
  /** the menus beside File as the bar draws them; Select's Feather row is the menu's `extra` */
  const menus = () => {
    const [canUndo, canRedo] = canStep(ed)
    return barMenus(ed.hasFilters).map(([id, name]) => ({
      label: ed.t(name),
      entries: () => [
        ...entries(ed, id, canUndo, canRedo),
        ...(id === 'select' ? [{ label: ed.t('feather'), command: 'image.select.feather' }] : []),
      ],
    }))
  }
  let adjustments: readonly { id: string; name: Key }[] = []

  /** a command of the options bar of `tool`: chosen first, as its rail button would, unless an edit is under way */
  const option = (tool: string, id: string, name: string, keys?: readonly string[]): SearchCommand => ({
    id,
    name,
    path: [ed.t(ed.toolDefs.get(tool as never)!.name)],
    ...(keys?.[0] ? { shortcut: formatCombo(keys[0], IS_MAC) } : {}),
    place: 'toolbar',
    direct: true,
  })

  function more(): SearchCommand[] {
    const tools = ed.t('tools')
    const out: SearchCommand[] = [
      // a group's tools its rail button does not show now: in the group's flyout
      ...ed.rail.flatMap((group) =>
        group.tools.map((def) => ({
          id: `image.tool.${def.id}`,
          name: ed.t(def.name),
          path: [tools],
          shortcut: group.group.letter,
          place: 'toolbar' as const,
          direct: true,
        })),
      ),
      ...ed.modes.map((mode) => option(mode.tool, `image.mode.${mode.id}`, ed.t(mode.name), mode.shortcut)),
      option('move', 'image.transform', lateText(ed.code, 'transform'), ['Mod+T']),
      ...adjustments.map((a) => ({
        id: `image.adjustment.${a.id}`,
        name: ed.t(a.name),
        path: [ed.t('layers'), ed.t('newAdjustmentLayer')],
        place: 'menu' as const,
        direct: true,
      })),
    ]
    // the keys whose action has no control: a row is a control's when its key or its name is shown on one
    const shown = new Set<string>(out.flatMap((c) => [c.name, c.shortcut ?? '']))
    const text = (at: Element, selector: string) => at.querySelector(selector)?.textContent?.trim() ?? ''
    for (const control of ed.root?.querySelectorAll('[data-command]') ?? []) {
      shown.add(control.getAttribute('aria-label') ?? text(control, '.gladoffice-file-menu-label'))
      shown.add(/\(([^()]+)\)$/.exec(control.getAttribute('title') ?? '')?.[1] ?? text(control, '.gladoffice-file-menu-key'))
    }
    for (const menu of menus())
      for (const row of menu.entries())
        if (row !== 'separator') {
          shown.add(row.label.replace(/…$/, ''))
          shown.add('shortcut' in row ? (row.shortcut ?? '') : '')
        }
    for (const row of ed.keyRows) {
      const label = typeof row.label === 'string' ? ed.t(row.label) : row.label.map((k) => ed.t(k)).join(', ')
      const keys = row.showText ? ed.t(row.showText) : shownKeys(row, IS_MAC).join(', ')
      if (row.id.startsWith('tool:') || shown.has(label) || shown.has(shownKeys(row, IS_MAC)[0]!)) continue
      out.push({ id: `image.key.${row.id.replace(/^\w+:/, '')}`, name: label, path: [], shortcut: keys, place: 'shortcut' })
    }
    return out
  }

  const generic = domSource({
    editor: 'image',
    root: () => ed.root,
    menus: () => [{ bar: '.pe-menubar .gladoffice-menubar', menus: menus() }],
    dictionaries: () => [
      [ed.strings, en],
      [Object.fromEntries(Object.keys(lateEn).map((k) => [k, lateText(ed.code, k as never)])), lateEn],
    ],
    // removes the layer without asking; opens a menu or a field to pick in
    noRun: ['image.layers.delete', 'image.layers.adjustment'],
    more,
    async reveal(id) {
      const [, kind, rest] = /^image\.(\w+)\.(.+)$/.exec(id) ?? []
      if (kind === 'tool') {
        const group = ed.toolDefs.get(rest as never)?.group
        if (ed.flyout?.group.group.id !== group) {
          closePopups(ed)
          $(`[data-pe-more="${group}"]`)?.click()
        }
      } else if (kind === 'adjustment') {
        if (ed.menu?.id !== 'adjustment') $('[data-pe-new-adjustment]')?.click()
      } else if (kind === 'mode' || id === 'image.transform') {
        const tool = kind === 'mode' ? ed.modes.find((m) => m.id === rest)?.tool : 'move'
        if (!tool) return null
        if (ed.tool !== tool) {
          if (editing(ed) || ed.busy) return null
          await choose(ed, tool as never)
        }
      } else return null
      return waitForElement(() => $(`[data-command="${id}"]`))
    },
  })
  return {
    ...generic,
    async commands() {
      adjustments = (await import('../adjust/registry')).ADJUSTMENTS
      return generic.commands()
    },
  }
}
