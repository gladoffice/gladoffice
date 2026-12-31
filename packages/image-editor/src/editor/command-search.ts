// SPDX-License-Identifier: Apache-2.0
// The image editor's command search (docs/spec/command-search.md, The index and the
// adapters): the shared generic adapter over what the editor draws and its menus' models;
// here only what it does not draw now (the rail groups' and Zoom's menu rows, the tools' modes, New adjustment
// layer's rows, the keys with no control) and how to show those. Loaded on use.
import { IS_MAC } from '@gladoffice/i18n'
import {
  domSource,
  waitForElement,
  type CommandSearchSource,
  type SearchCommand,
} from '@gladoffice/ui/command-search'
import { en, type Key } from '../i18n'
import { shownKeys } from '../key-sections'
import { formatCombo } from '../keys'
import { lateText } from '../late/strings.svelte'
import '../late/words'
import { en as lateEn } from '../late/locales/en'
import { barMenus } from './HeadMenus.svelte'
import { entries } from './menu-rows'
import { hasFlyout, VIEW_GROUPS } from '../tools/registry'
import { canStep, choose, editing } from './commands'
import { ALIGNS, DISTRIBUTES } from './align'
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
  const option = (
    tool: string,
    id: string,
    name: string,
    keys?: readonly string[],
  ): SearchCommand => ({
    id,
    name,
    path: [ed.t(ed.toolDefs.get(tool as never)!.name)],
    ...(keys?.[0] ? { shortcut: formatCombo(keys[0], IS_MAC) } : {}),
    place: 'toolbar',
    direct: true,
  })

  /**
   * the menu buttons whose rows are the commands (docs/spec/command-search.md, Menu buttons'
   * rows): a rail group with more tools, its flyout's tools; Zoom, its menu's Zoom in and out
   */
  function menuRows() {
    const tools = ed.t('tools')
    const row = (id: string, name: string, path: string, shortcut?: string): SearchCommand => ({
      id,
      name,
      path: [path],
      ...(shortcut ? { shortcut } : {}),
      place: 'toolbar',
      direct: true,
    })
    return [
      ...ed.rail
        .filter((group) => hasFlyout(group) && !VIEW_GROUPS.includes(group.group.id))
        .map((group) => ({
          opener: `.pe-rail [data-pe-group="${group.group.id}"]`,
          commands: group.tools.map((def) =>
            row(`image.tool.${def.id}`, ed.t(def.name), tools, group.group.letter),
          ),
        })),
      {
        opener: '[data-view-tool="zoom"]',
        commands: [
          row('image.zoomTool.in', ed.t('zoomIn'), ed.t('zoomToolButton')),
          row('image.zoomTool.out', ed.t('zoomOut'), ed.t('zoomToolButton')),
        ],
      },
    ]
  }

  function more(): SearchCommand[] {
    const out: SearchCommand[] = [
      ...ed.modes.map((mode) =>
        option(mode.tool, `image.mode.${mode.id}`, ed.t(mode.name), mode.shortcut),
      ),
      // the Move tool's Align buttons
      ...ALIGNS.map((how) =>
        option(
          'move',
          `image.align.${how}`,
          lateText(ed.code, `align${how[0]!.toUpperCase()}${how.slice(1)}` as 'alignLeft'),
        ),
      ),
      ...DISTRIBUTES.map(([axis, name]) =>
        option('move', `image.distribute.${axis}`, lateText(ed.code, name)),
      ),
      ...adjustments.map((a) => ({
        id: `image.adjustment.${a.id}`,
        name: ed.t(a.name),
        path: [ed.t('layers'), ed.t('newAdjustmentLayer')],
        place: 'menu' as const,
        direct: true,
      })),
    ]
    // the keys whose action has no control: a row is a control's when its key or its name is shown on one
    const shown = new Set<string>(
      [...out, ...menuRows().flatMap((m) => m.commands)].flatMap((c) => [c.name, c.shortcut ?? '']),
    )
    const text = (at: Element, selector: string) =>
      at.querySelector(selector)?.textContent?.trim() ?? ''
    for (const control of ed.root?.querySelectorAll('[data-command]') ?? []) {
      shown.add(control.getAttribute('aria-label') ?? text(control, '.gladoffice-file-menu-label'))
      shown.add(
        /\(([^()]+)\)$/.exec(control.getAttribute('title') ?? '')?.[1] ??
          text(control, '.gladoffice-file-menu-key'),
      )
    }
    for (const menu of menus())
      for (const row of menu.entries())
        if (row !== 'separator') {
          shown.add(row.label.replace(/…$/, ''))
          shown.add('shortcut' in row ? (row.shortcut ?? '') : '')
        }
    for (const row of ed.keyRows) {
      const label =
        typeof row.label === 'string' ? ed.t(row.label) : row.label.map((k) => ed.t(k)).join(', ')
      const keys = row.showText ? ed.t(row.showText) : shownKeys(row, IS_MAC).join(', ')
      if (row.id.startsWith('tool:') || shown.has(label) || shown.has(shownKeys(row, IS_MAC)[0]!))
        continue
      out.push({
        id: `image.key.${row.id.replace(/^\w+:/, '')}`,
        name: label,
        path: [],
        shortcut: keys,
        place: 'shortcut',
      })
    }
    return out
  }

  const generic = domSource({
    editor: 'image',
    root: () => ed.root,
    menus: () => [{ bar: '.pe-menubar .gladoffice-menubar', menus: menus() }],
    dictionaries: () => [
      [ed.strings, en],
      [
        Object.fromEntries(Object.keys(lateEn).map((k) => [k, lateText(ed.code, k as never)])),
        lateEn,
      ],
    ],
    // removes the layer without asking; opens a menu or a field to pick in
    noRun: ['image.layers.delete', 'image.layers.adjustment'],
    more,
    menuRows,
    async reveal(id) {
      const [, kind, rest] = /^image\.(\w+)\.(.+)$/.exec(id) ?? []
      if (kind === 'adjustment') {
        if (ed.menu?.id !== 'adjustment') $('[data-pe-new-adjustment]')?.click()
      } else if (kind === 'mode' || kind === 'align' || kind === 'distribute') {
        const tool = kind !== 'mode' ? 'move' : ed.modes.find((m) => m.id === rest)?.tool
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
