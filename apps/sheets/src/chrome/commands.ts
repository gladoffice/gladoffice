// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice. The Sheets ribbon (formerly ExcelShell.tsx) as one command registry
// that drives the Svelte toolbar, its menus and the keyboard shortcuts.
import type { PivotEditSeed } from '../renderer/dialog-models'
import type { Translate } from './i18n'
import type { ChromeDialog, ChromeSnapshot } from './types'
import type { RibbonContext, Command, RibbonItem, RibbonTab } from './ribbon/model'
import { HOME, INSERT } from './ribbon/home-insert'
import { PAGE_LAYOUT, FORMULAS, DATA, REVIEW, VIEW } from './ribbon/layout-to-view'
import { CHART_DESIGN } from './ribbon/chart-design'
export { FUNCTION_CATEGORIES } from './ribbon/model'
export type { RibbonContext, Label, Command, RibbonItem, RibbonTabId } from './ribbon/model'
export { normalView, pageBreakView } from './ribbon/layout-to-view'

/** The ribbon: the fixed tabs in Excel's order, then the contextual Chart Design tab. */
export const RIBBON: readonly RibbonTab[] = [
  HOME,
  INSERT,
  PAGE_LAYOUT,
  FORMULAS,
  DATA,
  REVIEW,
  VIEW,
  CHART_DESIGN,
]

/** Every command string an entry can run with this context, menus included. */
export function registryCommands(c: RibbonContext): string[] {
  const out: string[] = []
  const add = (command: Command): void => {
    const value = typeof command === 'string' ? command : command(c)
    if (value) out.push(value)
  }
  const visit = (item: RibbonItem): void => {
    switch (item.kind) {
      case 'large':
      case 'row':
      case 'tool':
        add(item.command)
        break
      case 'large-menu':
      case 'row-menu':
      case 'select':
        for (const option of item.options(c)) {
          const value = item.pick ? item.pick(option.value, c) : option.value
          if (value) out.push(value)
        }
        break
      case 'checks':
        for (const entry of item.items) add(entry.command)
        break
      case 'box':
        item.items.forEach(visit)
        break
      case 'widget':
        break
    }
  }
  for (const tab of RIBBON) for (const group of tab.groups(c)) group.items.forEach(visit)
  return out
}

// ---- The chrome's own commands ------------------------------------------------

const CHART_TEXT: Record<string, 'title' | 'axis-category' | 'axis-value'> = {
  'chart-element-title': 'title',
  'chart-element-axis-cat': 'axis-category',
  'chart-element-axis-val': 'axis-value',
}

const SIMPLE_DIALOGS: Record<string, ChromeDialog> = {
  'format-cells': { kind: 'format-cells' },
  'row-height-open': { kind: 'axis-size', axis: 'row' },
  'col-width-open': { kind: 'axis-size', axis: 'col' },
  'link-open': { kind: 'link' },
  'sort-custom-open': { kind: 'sort' },
  'remove-duplicates-open': { kind: 'remove-duplicates' },
  'csv-reopen-open': { kind: 'csv-delimiter', reopen: true },
  'name-manager-open': { kind: 'name-manager' },
  'pivot-open': { kind: 'pivot' },
  'insert-function-open': { kind: 'insert-function', category: 'All' },
  'goal-seek-open': { kind: 'goal-seek' },
  'subtotal-open': { kind: 'subtotal' },
  'consolidate-open': { kind: 'consolidate' },
  'goto-open': { kind: 'goto' },
  'zoom-open': { kind: 'zoom' },
  'header-footer-open': { kind: 'header-footer' },
  'allow-edit-ranges-open': { kind: 'allow-edit-ranges' },
}

/** The commands the chrome runs itself (dialogs, the AI panel, the formula bar fold). */
export const CHROME_COMMANDS: readonly string[] = [
  ...Object.keys(SIMPLE_DIALOGS),
  ...Object.keys(CHART_TEXT),
  'pivot-edit',
  'pivot-refresh',
  'formula-bar-toggle',
]

/** What the chrome needs to run its own commands. */
interface ChromeCommandHost {
  readonly snapshot: ChromeSnapshot
  readonly actions: {
    pivotEditSeed(): PivotEditSeed | null
    refreshPivot(): string | null
    command(command: string): void
    runAiPreset(presetId: string): void
  }
  readonly t: Translate
  openDialog(dialog: ChromeDialog): void
}

/**
 * Runs a command the chrome owns and returns true, or returns false for one the
 * controller's dispatcher (`ribbon-actions.ts`) handles.
 */
export function runChromeCommand(command: string, host: ChromeCommandHost): boolean {
  const simple = SIMPLE_DIALOGS[command]
  if (simple) {
    host.openDialog(simple)
    return true
  }
  if (command.startsWith('insert-function-open:')) {
    host.openDialog({
      kind: 'insert-function',
      category: command.slice('insert-function-open:'.length),
    })
    return true
  }
  const chartText = CHART_TEXT[command]
  if (chartText) {
    if (host.snapshot.selectedChart) host.openDialog({ kind: 'chart-text', target: chartText })
    return true
  }
  if (command === 'pivot-edit') {
    const seed = host.actions.pivotEditSeed()
    if (seed) host.openDialog({ kind: 'pivot-edit', seed })
    return true
  }
  if (command === 'pivot-refresh') {
    const error = host.actions.refreshPivot()
    if (error) host.actions.command(`error:${error}`)
    return true
  }
  if (command.startsWith('ai-run:')) {
    host.actions.runAiPreset(`sheets.translate:${command.slice('ai-run:'.length)}`)
    return true
  }
  if (command === 'formula-bar-toggle') {
    // Univer keeps the formula bar's expanded state in component state with no
    // command behind it; the fold arrow is the only way in. The arrow has no data
    // attribute or label, so it is found by its icon's component class (the only
    // DropdownIcon in sheets-ui), not by Univer's utility classes.
    document
      .querySelector('[data-u-comp="formula-bar"] .univerjs-icon-dropdown-icon')
      ?.parentElement?.click()
    return true
  }
  return false
}
