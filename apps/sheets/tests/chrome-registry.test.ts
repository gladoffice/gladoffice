// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Svelte chrome (src/chrome): one command registry drives the ribbon, its
// menus and the keyboard, and the frame follows the language live.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { flushSync } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'

import Chrome from '../src/chrome/Chrome.svelte'
import {
  CHROME_COMMANDS,
  RIBBON,
  registryCommands,
  type RibbonContext,
} from '../src/chrome/commands'
import { loadLanguage, translator } from '../src/chrome/i18n'
import { installKeyboard } from '../src/chrome/keyboard'
import { EMPTY_SNAPSHOT, type SelectedChartRibbon } from '../src/chrome/types'
import { click, keydown, mountChromePart, type Mounted } from './chrome-harness'

const source = (path: string): string => readFileSync(join(__dirname, '../src', path), 'utf8')

let mounted: Mounted | null = null
afterEach(() => {
  mounted?.destroy()
  mounted = null
  document.body.innerHTML = ''
})

const chart: SelectedChartRibbon = {
  title: 'Sales',
  convertible: 'column',
  currentType: 'column',
  canEdit: true,
  isPie: false,
  hasAxes: true,
  canLabel: true,
  seriesCount: 2,
  categoryCount: 3,
  series: [],
}

function context(selectedChart: SelectedChartRibbon | null): RibbonContext {
  return {
    lang: 'en',
    aiAvailable: true,
    s: { ...EMPTY_SNAPSHOT, openingWorkbook: false, selectedChart },
    t: translator('en'),
    colors: { font: '#c00000', fill: '#fff2cc', border: '#000000' },
    formulaNames: () => ['Sales'],
  }
}

const tabButtons = (): HTMLButtonElement[] => [
  ...document.querySelectorAll<HTMLButtonElement>('.ribbon-tab-list > button'),
]

describe('the ribbon renders every tab from the command registry', () => {
  it('shows the fixed tabs in order, and Chart Design only while a chart is selected', () => {
    mounted = mountChromePart(Chrome, {})
    const fixed = RIBBON.filter((tab) => !tab.contextual).map((tab) => translator('en')(tab.label))
    expect(tabButtons().map((button) => button.textContent)).toEqual(fixed)
    mounted.chrome.publish({ ...mounted.chrome.snapshot, selectedChart: chart })
    flushSync()
    expect(tabButtons().map((button) => button.textContent)).toEqual([...fixed, 'Chart Design'])
  })

  it('renders each tab’s groups, labelled for assistive tech', async () => {
    mounted = mountChromePart(Chrome, {}, { snapshot: { selectedChart: chart } })
    await mounted.chrome.printLayout.load()
    const c = context(chart)
    for (const [index, tab] of RIBBON.entries()) {
      click(tabButtons()[index]!)
      const labels = [...document.querySelectorAll('[data-ribbon-body] > .ribbon-group')].map(
        (group) => group.getAttribute('aria-label'),
      )
      const expected = tab
        .groups(c)
        .map((group) => (typeof group.label === 'function' ? group.label(c) : c.t(group.label)))
      expect(labels, tab.id).toEqual(expected)
    }
  })

  it('offers Switch Row/Column when the series can be replaced', () => {
    const disabled = (selectedChart: SelectedChartRibbon) => {
      mounted?.destroy()
      mounted = mountChromePart(Chrome, {}, { snapshot: { selectedChart } })
      click(tabButtons().at(-1)!)
      return document.querySelector<HTMLButtonElement>('[data-tip="Switch Row/Column"]')!.disabled
    }
    const bars = { name: 'Bars', categories: ['a', 'b'], values: [1, 2] }
    const combo = { ...chart, series: [bars, { ...bars, name: 'Line' }] }
    expect(disabled(combo)).toBe(false)
    expect(disabled({ ...combo, seriesFixed: true })).toBe(true)
    expect(disabled({ ...combo, series: [bars, { ...bars, values: [1] }] })).toBe(true)
    expect(disabled({ ...chart, series: [{ ...bars, categories: Array(25).fill('a') }] })).toBe(
      true,
    )
  })

  it('runs a button’s command through the controller and opens chrome dialogs itself', () => {
    mounted = mountChromePart(Chrome, {}, { actions: { pivotFields: () => [] } })
    click(document.querySelector('[data-tip="Bold"]')!)
    expect(mounted.commands).toEqual(['bold'])
    click(tabButtons().find((button) => button.textContent === 'Data')!)
    click(document.querySelector('[data-tip="Subtotal"]')!)
    expect(mounted.chrome.dialog).toEqual({ kind: 'subtotal' })
    expect(mounted.commands).toEqual(['bold'])
  })

  it('menus list their options and run the picked one', () => {
    mounted = mountChromePart(Chrome, {})
    click(tabButtons().find((button) => button.textContent === 'View')!)
    click(document.querySelector('button[aria-label="Freeze Panes"]')!)
    const options = [...document.querySelectorAll('.menu-select-drop [role="option"]')]
    expect(options.length).toBe(4)
    click(options[1]!)
    expect(mounted.commands).toEqual(['freeze-top-row'])
  })

  it('no control names AI until a provider is configured', () => {
    mounted = mountChromePart(Chrome, {})
    // Home has no AI group (the shell's AI button opens the panel)
    expect(document.querySelector('[aria-label="AI assistant"], .ai-entry')).toBeNull()
    click(tabButtons().find((button) => button.textContent === 'Review')!)
    // Translate itself stays, for the device (docs/spec/translate-offline.md)
    const ai = () =>
      document.querySelector('[data-ribbon-body] :is(.gladoffice-ai, [data-tip*="with AI"])')
    expect(ai()).toBeNull()
    mounted.chrome.aiAvailable = true
    flushSync()
    expect(ai()).not.toBeNull()
  })
})

describe('every registry command is handled by the chrome or the dispatcher', () => {
  // The dispatcher (ribbon-actions.ts and its parts) and the controller's own cases
  // (App.tsx and app/ribbon-dispatch.ts, the page-layout and pivot actions) name every
  // command they handle.
  const dispatcher = [
    'renderer/ribbon-actions.ts',
    'renderer/ribbon-actions/view-insert-commands.ts',
    'renderer/ribbon-actions/style-commands.ts',
    'renderer/App.tsx',
    'renderer/app/ribbon-dispatch.ts',
    'renderer/page-layout-actions.ts',
    'renderer/app-constants.ts',
  ]
    .map(source)
    .join('\n')
  const handled = (command: string): boolean => {
    if (CHROME_COMMANDS.includes(command)) return true
    if (/^(insert-function-open|ai-run):/.test(command)) return true
    const name = command.split(':')[0]!
    if (dispatcher.includes(`'${command}'`) || dispatcher.includes(`'${name}'`)) return true
    // Families the dispatcher matches by prefix (chart-type-…, page-layout:…).
    return [...dispatcher.matchAll(/startsWith\('([^']+)'\)/g)].some(([, prefix]) =>
      command.startsWith(prefix!),
    )
  }

  for (const selectedChart of [null, chart]) {
    it(selectedChart ? 'with a chart selected' : 'without a chart', () => {
      const missing = registryCommands(context(selectedChart)).filter(
        (command) => !handled(command),
      )
      expect(missing).toEqual([])
    })
  }
})

describe('Sheets chrome follows language and theme live', () => {
  it('relabels tabs, groups, the File menu and the status bar without remounting', async () => {
    // web/index.ts switches only once the language's dictionaries have loaded
    await loadLanguage('fr')
    mounted = mountChromePart(Chrome, {})
    click(tabButtons().find((button) => button.textContent === 'Data')!)
    const header = document.querySelector('.excel-header')
    mounted.chrome.lang = 'fr'
    flushSync()
    expect(document.querySelector('.excel-header')).toBe(header)
    expect(tabButtons()[0]!.textContent).toBe('Accueil')
    // the File menu's own words are a fetch of their own (docs/spec/i18n.md)
    await vi.waitFor(() => {
      flushSync()
      expect(document.querySelector('.gladoffice-file-menu-trigger')!.textContent?.trim()).toBe(
        'Fichier',
      )
    })
    // The open tab stays open.
    expect(tabButtons().find((button) => button.classList.contains('active'))!.textContent).toBe(
      'Données',
    )
    expect(document.querySelector('[aria-label="Trier et filtrer"]')).not.toBeNull()
    expect(document.querySelector('[data-zoom-group] button')!.getAttribute('aria-label')).toBe(
      translator('fr')('appZoomOut'),
    )
  })

  it('takes every colour from the theme tokens (no inline chrome colours)', () => {
    mounted = mountChromePart(Chrome, {})
    for (const element of document.querySelectorAll<HTMLElement>(
      '.excel-header *, .status-bar *',
    )) {
      const inline = element.getAttribute('style') ?? ''
      // Colour swatches echo document colours (the font, fill and border tools).
      if (element.closest('.swatch-letter')) continue
      expect(inline).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(/i)
    }
  })
})

describe('the keyboard goes through the same dispatcher', () => {
  it('F9 recalculates; Ctrl+1 on the grid opens Format Cells', () => {
    mounted = mountChromePart(Chrome, {}, { actions: { anchorValue: () => null } })
    const remove = installKeyboard(mounted.chrome)
    keydown(window, { key: 'F9', code: 'F9' })
    expect(mounted.commands).toEqual(['calculate-now'])
    const grid = document
      .querySelector('#univer-container')!
      .appendChild(document.createElement('canvas'))
    keydown(grid, { key: '1', code: 'Digit1', ctrlKey: true })
    flushSync()
    expect(mounted.chrome.dialog).toEqual({ kind: 'format-cells' })
    remove()
  })

  it('Ctrl+P prints, but not a key of an input method that is composing', () => {
    mounted = mountChromePart(Chrome, {}, { actions: { anchorValue: () => null } })
    const remove = installKeyboard(mounted.chrome)
    const print = { key: 'p', code: 'KeyP', ctrlKey: true }
    keydown(window, { ...print, isComposing: true })
    expect(mounted.commands).toEqual([])
    keydown(window, print)
    expect(mounted.commands).toEqual(['print'])
    remove()
  })

  it('Delete on the grid runs clear-contents and Ctrl+Shift+- on the grid runs border:none', () => {
    mounted = mountChromePart(Chrome, {}, { actions: { anchorValue: () => null } })
    const remove = installKeyboard(mounted.chrome)
    const grid = document
      .querySelector('#univer-container')!
      .appendChild(document.createElement('canvas'))
    keydown(grid, { key: 'Delete', code: 'Delete' })
    expect(mounted.commands).toEqual(['clear-contents'])
    keydown(grid, { key: '_', code: 'Minus', ctrlKey: true, shiftKey: true })
    expect(mounted.commands).toEqual(['clear-contents', 'border:none'])
    remove()
  })
})
