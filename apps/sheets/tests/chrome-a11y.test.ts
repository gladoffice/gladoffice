// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// What assistive tech reads from the Sheets chrome: names, and states that are not
// shown by colour alone.
import { flushSync, tick } from 'svelte'
import { afterEach, describe, expect, it } from 'vitest'
import Chrome from '../src/chrome/Chrome.svelte'
import Dialogs from '../src/chrome/dialogs/Dialogs.svelte'
import StatusBar from '../src/chrome/StatusBar.svelte'
import { EMPTY_SNAPSHOT } from '../src/chrome/types'
import { click, dialogCard, mountChromePart, type Mounted } from './chrome-harness'
import { loadLanguage } from '../src/chrome/i18n'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.destroy()
  mounted = undefined
  document.body.innerHTML = ''
})

const button = (name: string): HTMLButtonElement =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (candidate) => candidate.getAttribute('aria-label') === name,
  )!

describe('ribbon toggles', () => {
  it('Bold, Italic, Underline and Strikethrough are named and expose their state', () => {
    mounted = mountChromePart(
      Chrome,
      {},
      {
        snapshot: {
          selectionFormat: {
            ...({} as NonNullable<typeof EMPTY_SNAPSHOT.selectionFormat>),
            bold: true,
            italic: false,
            underline: true,
            strike: false,
            wrap: true,
          },
        },
      },
    )
    expect(button('Bold').getAttribute('aria-pressed')).toBe('true')
    expect(button('Italic').getAttribute('aria-pressed')).toBe('false')
    expect(button('Underline').getAttribute('aria-pressed')).toBe('true')
    expect(button('Strikethrough').getAttribute('aria-pressed')).toBe('false')
    expect(button('Double underline')).toBeDefined()
    expect(button('Wrap text').getAttribute('aria-pressed')).toBe('true')
  })

  it('the selected ribbon tab is marked current', () => {
    mounted = mountChromePart(Chrome, {})
    const tabs = [...document.querySelectorAll<HTMLButtonElement>('.ribbon-tabs > button')].filter(
      (tab) => !tab.classList.contains('qa-btn'),
    )
    expect(tabs.filter((tab) => tab.getAttribute('aria-current') === 'true')).toHaveLength(1)
    expect(tabs.find((tab) => tab.getAttribute('aria-current') === 'true')?.textContent).toBe(
      'Home',
    )
  })

  it('Sheet Options checks expose aria-checked', () => {
    mounted = mountChromePart(
      Chrome,
      {},
      {
        snapshot: {
          pageLayout: { ...EMPTY_SNAPSHOT.pageLayout, showGridlines: true, printGridlines: false },
        },
      },
    )
    const pageLayout = [...document.querySelectorAll<HTMLButtonElement>('.ribbon-tabs > button')]
      .filter((tab) => tab.textContent === 'Page Layout')
      .at(0)!
    click(pageLayout)
    const checks = [...document.querySelectorAll<HTMLElement>('.check-item')]
    expect(checks.length).toBeGreaterThan(1)
    expect(checks[0]!.getAttribute('role')).toBe('checkbox')
    expect(checks[0]!.getAttribute('aria-checked')).toBe('true')
    expect(checks[1]!.getAttribute('aria-checked')).toBe('false')
  })
})

it('sheet tabs follow the language and footer remounts', async () => {
  await loadLanguage('de')
  await loadLanguage('fr')
  mounted = mountChromePart(Chrome, {}, { lang: 'de' })
  const container = document.querySelector('#univer-container')!
  const tabs = document.createElement('div')
  tabs.setAttribute('data-u-comp', 'slide-tab-bar')
  tabs.setAttribute('role', 'tablist')
  tabs.setAttribute('aria-label', 'Sheet tabs')
  container.append(tabs)
  await tick()
  expect(tabs.getAttribute('aria-label')).toBe('Blattregister')
  mounted.chrome.lang = 'fr'
  flushSync()
  expect(tabs.getAttribute('aria-label')).toBe('Onglets de feuille')
  tabs.remove()
  const replacement = tabs.cloneNode() as HTMLElement
  replacement.setAttribute('aria-label', 'Sheet tabs')
  container.append(replacement)
  await tick()
  expect(replacement.getAttribute('aria-label')).toBe('Onglets de feuille')
})

describe('status bar zoom', () => {
  it('the zoom slider is named and reads its value as a percentage in the app language', () => {
    mounted = mountChromePart(StatusBar, {}, { snapshot: { zoomPercent: 125 }, lang: 'fr' })
    const slider = document.querySelector<HTMLInputElement>('.zoom-slider')!
    expect(slider.getAttribute('aria-label')).toBe(mounted.chrome.t('appZoomLabel'))
    const percent = new Intl.NumberFormat('fr-FR', { style: 'percent' }).format(1.25)
    expect(slider.getAttribute('aria-valuetext')).toBe(percent)
    expect(document.querySelector('.zoom-value')!.textContent).toBe(percent)
  })
})

describe('dialogs', () => {
  async function open(command: string, actions: Parameters<typeof mountChromePart>[2] = {}) {
    mounted = mountChromePart(Dialogs, {}, actions)
    mounted.chrome.run(command)
    flushSync()
    return dialogCard(mounted.target)
  }

  it('dialog tabs mark the selected one', async () => {
    const dialog = await open('format-cells', {
      actions: { activeCell: () => 'A1', anchorValue: () => null },
      snapshot: { selectionFormat: null },
    })
    const tabs = [...dialog.querySelectorAll<HTMLButtonElement>('.dialog-tabs button')]
    expect(dialog.querySelector('.dialog-tabs')!.getAttribute('role')).toBe('tablist')
    expect(tabs.map((tab) => tab.getAttribute('aria-selected'))[0]).toBe('true')
    click(tabs[1]!)
    expect(tabs[1]!.getAttribute('aria-selected')).toBe('true')
    expect(tabs[0]!.getAttribute('aria-selected')).toBe('false')
  })

  it('Name Manager rows are selectable from the keyboard', async () => {
    const names = [
      { name: 'Sales', ref: '=Sheet1!$A$1', scopeSheetId: null, scopeLabel: 'Workbook' },
    ]
    const dialog = await open('name-manager-open', {
      actions: {
        definedNames: () => ({ names, sheets: [], activeSheetId: null }),
        definedNameAction: () => null,
      },
    })
    const row = dialog.querySelector<HTMLButtonElement>('.name-manager-table tbody button')!
    expect(row.textContent).toBe('Sales')
    expect(row.getAttribute('aria-pressed')).toBe('false')
    row.focus()
    click(row)
    expect(row.getAttribute('aria-pressed')).toBe('true')
    expect(dialog.querySelector<HTMLInputElement>('input')!.value).toBe('Sales')
  })

  it('Allow Edit Ranges suggests a free name after an add', async () => {
    const dialog = await open('allow-edit-ranges-open', {
      actions: {
        protectedRanges: () => ({
          ranges: [{ name: 'Range3', sqref: 'B1', hasPassword: false }],
          error: null,
        }),
      },
      snapshot: { activeCellA1: 'A1' },
    })
    expect(dialog.querySelector<HTMLInputElement>('input')!.value).toBe('Range2')
    const add = [...dialog.querySelectorAll<HTMLButtonElement>('button')].find(
      (candidate) => candidate.textContent?.trim() === mounted!.chrome.t('dlgRangeAdd'),
    )!
    click(add)
    // Range2 and Range3 are taken now
    expect(dialog.querySelectorAll('.allow-edit-name')).toHaveLength(2)
    expect(dialog.querySelector<HTMLInputElement>('input')!.value).toBe('Range4')
  })

  it('Goal Seek reads a decimal comma in French', async () => {
    const calls: number[] = []
    const dialog = await open('goal-seek-open', {
      actions: {
        activeCell: () => 'B5',
        goalSeek: async (_set: string, toValue: number) => {
          calls.push(toValue)
          return { found: true, solution: 0.5, reached: toValue, iterations: 1 }
        },
      },
      lang: 'fr',
    })
    const [, toValue, byCell] = [...dialog.querySelectorAll<HTMLInputElement>('input')]
    toValue!.value = '1,5'
    toValue!.dispatchEvent(new Event('input', { bubbles: true }))
    byCell!.value = 'B2'
    byCell!.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    click(dialog.querySelector<HTMLButtonElement>('.primary-action')!)
    await Promise.resolve()
    expect(calls).toEqual([1.5])
  })

  it('the Insert Icons colours are named, not given as hex codes', async () => {
    mounted = mountChromePart(Dialogs, {}, { actions: { insertIcon: () => {} } })
    mounted.chrome.openDialog({ kind: 'icons' })
    flushSync()
    const dialog = await dialogCard(mounted.target)
    const swatches = [...dialog.querySelectorAll<HTMLButtonElement>('[role="radio"]')]
    expect(swatches.length).toBeGreaterThan(0)
    for (const swatch of swatches) expect(swatch.getAttribute('aria-label')).not.toMatch(/^#/)
  }, 30_000)
})
