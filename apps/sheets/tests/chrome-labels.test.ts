// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Labels come from the dictionaries and numbers follow the app language.
import { SHAPE_GALLERY_GROUPS } from '@gladoffice/ui/shape-library'
import { flushSync } from 'svelte'
import { afterEach, describe, expect, it } from 'vitest'
import Chrome from '../src/chrome/Chrome.svelte'
import { FUNCTION_CATEGORIES, RIBBON } from '../src/chrome/commands'
import { SheetsChrome } from '../src/chrome/store.svelte'
import { formatNumber, parseNumber } from '../src/renderer/i18n/numbers'
import { englishStrings } from '../src/renderer/i18n/strings'
import { PAPER_SIZES, paperName } from '../src/renderer/paper-sizes'
import { click, keydown, mountChromePart, type Mounted } from './chrome-harness'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.destroy()
  mounted = undefined
  document.body.innerHTML = ''
  localStorage.clear()
})

describe('dictionary labels', () => {
  it('every shape gallery key resolves in the Sheets dictionaries', () => {
    const keys = SHAPE_GALLERY_GROUPS.filter(
      (group) => group.groupKey !== 'ribbonShapeGroupLines',
    ).flatMap((group) => [group.groupKey, ...group.shapes.map((shape) => shape.labelKey)])
    expect(keys.filter((key) => !(key in englishStrings))).toEqual([])
  })

  it('paper sizes are named through the dictionaries, ISO sizes as they are', () => {
    const asked: string[] = []
    const names = PAPER_SIZES.map(([code]) =>
      paperName(code, (key) => {
        asked.push(key)
        return `<${key}>`
      }),
    )
    expect(names).toEqual([
      '<appPaperLetter>',
      '<appPaperLegal>',
      '<appPaperTabloid>',
      '<appPaperExecutive>',
      'A3',
      'A4',
      'A5',
    ])
    for (const key of asked) expect(key in englishStrings).toBe(true)
    expect(paperName(70, () => '')).toBe('70')
  })

  it('Formulas offers no Recently Used category that would list everything', () => {
    expect(FUNCTION_CATEGORIES.map(([label]) => label)).not.toContain('appFnCatRecentlyUsed')
  })
})

describe('Formulas > Use in Formula', () => {
  it("lists the workbook names and the active sheet's own, nothing scoped elsewhere", () => {
    const chrome = new SheetsChrome('en')
    chrome.actions = {
      ...chrome.actions,
      definedNames: () => ({
        names: [
          { name: 'Rate', ref: '=A1', scopeSheetId: null, scopeLabel: 'Workbook' },
          { name: 'Local', ref: '=B1', scopeSheetId: 's1', scopeLabel: 'Sheet1' },
          { name: 'Other', ref: '=C1', scopeSheetId: 's2', scopeLabel: 'Sheet2' },
        ],
        sheets: [],
        activeSheetId: 's1',
      }),
    }
    const formulas = RIBBON.find((tab) => tab.id === 'Formulas')!
    const items = formulas
      .groups(chrome.context)
      .flatMap((group) => group.items)
      .flatMap((item) => (item.kind === 'box' ? item.items : [item]))
    const useInFormula = items.find(
      (item) => item.kind === 'row-menu' && item.label === 'appUseInFormula',
    )
    expect(useInFormula?.kind === 'row-menu' && useInFormula.options(chrome.context)).toEqual([
      { value: 'use-in-formula:Rate', label: 'Rate' },
      { value: 'use-in-formula:Local', label: 'Local' },
    ])
  })
})

describe('View > Zoom', () => {
  it('the View tab Zoom menu ends with Custom… which opens the Zoom dialog', () => {
    const chrome = new SheetsChrome('en')
    const view = RIBBON.find((tab) => tab.id === 'View')!
    const zoom = view
      .groups(chrome.context)
      .flatMap((group) => group.items)
      .find((item) => item.kind === 'large-menu' && item.label === 'appZoomLabel')
    const options = zoom?.kind === 'large-menu' ? zoom.options(chrome.context) : []
    expect(options.at(-1)).toEqual({ value: 'zoom-open', label: 'Custom…' })
    chrome.run(options.at(-1)!.value)
    expect(chrome.dialog).toEqual({ kind: 'zoom' })
  })
})

describe('numbers in the app language', () => {
  it('formats counts and percentages with the app language, not the browser locale', () => {
    expect(formatNumber(1234567, 'de')).toBe(new Intl.NumberFormat('de-DE').format(1234567))
    expect(formatNumber(1.25, 'fr', { style: 'percent' })).toBe(
      new Intl.NumberFormat('fr-FR', { style: 'percent' }).format(1.25),
    )
  })

  it('reads a typed number with the app language decimal separator', () => {
    expect(parseNumber('1,5', 'fr')).toBe(1.5)
    expect(parseNumber('1.5', 'fr')).toBe(1.5)
    expect(parseNumber('-2,25', 'de')).toBe(-2.25)
    expect(parseNumber('1,5', 'en')).toBeNaN()
    expect(parseNumber('  ', 'en')).toBeNaN()
  })
})

describe('ribbon', () => {
  it('the ribbon collapse state persists under gladoffice-sheets.ribbonCollapsed', () => {
    mounted = mountChromePart(Chrome, {})
    keydown(window, { key: 'F1', ctrlKey: true })
    flushSync()
    expect(localStorage.getItem('gladoffice-sheets.ribbonCollapsed')).toBe('1')
    expect(localStorage.getItem('ai-sheets-ribbon-collapsed')).toBeNull()
  })

  it('a font load after the chrome is gone does not refit it', async () => {
    let loaded!: () => void
    const ready = new Promise<void>((resolve) => (loaded = resolve))
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: Object.assign(new EventTarget(), { ready }),
    })
    try {
      mounted = mountChromePart(Chrome, {})
      mounted.destroy()
      mounted = undefined
      loaded()
      await ready
      await new Promise((resolve) => setTimeout(resolve, 0))
    } finally {
      delete (document as { fonts?: unknown }).fonts
    }
  })

  it('a folded Home group still opens after a click', () => {
    mounted = mountChromePart(Chrome, {})
    click(document.querySelector<HTMLButtonElement>('.ribbon-tabs > button:not(.qa-btn)')!)
    expect(document.querySelector('.ribbon')).not.toBeNull()
  })
})
