// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// What assistive tech reads from the Sheets chrome: names, and states that are not
// shown by colour alone.
import { flushSync, tick } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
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

  it('one ribbon tab is marked selected', () => {
    mounted = mountChromePart(Chrome, {})
    const tabs = [...document.querySelectorAll<HTMLButtonElement>('.ribbon-tab-list > button')]
    expect(tabs.filter((tab) => tab.getAttribute('aria-selected') === 'true')).toHaveLength(1)
    expect(tabs.find((tab) => tab.getAttribute('aria-selected') === 'true')?.textContent).toBe(
      'Home',
    )
  })

  it('Sheet Options checks expose aria-checked', async () => {
    mounted = mountChromePart(
      Chrome,
      {},
      {
        snapshot: {
          pageLayout: { ...EMPTY_SNAPSHOT.pageLayout, showGridlines: true, printGridlines: false },
        },
      },
    )
    const pageLayout = [
      ...document.querySelectorAll<HTMLButtonElement>('.ribbon-tab-list > button'),
    ]
      .filter((tab) => tab.textContent === 'Page Layout')
      .at(0)!
    click(pageLayout)
    await mounted.chrome.printLayout.load()
    await tick()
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
  const slider = () => document.querySelector<HTMLElement>('.status-bar [role="slider"]')!
  const percent = () =>
    document.querySelector<HTMLButtonElement>('.status-bar [data-zoom-percent]')!

  it('the zoom slider is named and reads its value as a percentage in the app language', () => {
    mounted = mountChromePart(StatusBar, {}, { snapshot: { zoomPercent: 125 }, lang: 'fr' })
    expect(slider().getAttribute('aria-label')).toBe(mounted.chrome.t('appZoomLabel'))
    expect(slider().getAttribute('aria-valuenow')).toBe('125')
    expect(slider().getAttribute('aria-valuemin')).toBe('10')
    expect(slider().getAttribute('aria-valuemax')).toBe('400')
    expect(percent().textContent?.trim()).toBe('125%')
    expect(percent().getAttribute('aria-label')).toBe(`${mounted.chrome.t('appZoomLevel')} 125%`)
  })

  it('Sheets status bar zoom group reads zoom out, slider, zoom in, percentage and no fits', async () => {
    mounted = mountChromePart(StatusBar, {}, { snapshot: { zoomPercent: 100 } })
    const group = document.querySelector<HTMLElement>('.status-bar [data-zoom-group]')!
    const names = [...group.querySelectorAll<HTMLElement>('button, [role="slider"]')].map((el) =>
      el.getAttribute('aria-label'),
    )
    expect(names).toEqual([
      'Zoom out',
      'Zoom',
      'Zoom in',
      expect.stringMatching(/^Zoom level \d+%$/),
    ])
    for (const control of group.querySelectorAll<HTMLElement>('button, [role="slider"]'))
      expect(control.getAttribute('data-tip')).toBeTruthy()
    click(button('Zoom out'))
    click(button('Zoom in'))
    expect(mounted.commands).toEqual(['zoom-out', 'zoom-in'])
    // the percentage is edited in place and clamped by the controller's zoom: command
    click(percent())
    await tick()
    const field = document.querySelector<HTMLInputElement>('[data-zoom-percent-field]')!
    field.value = '900'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    flushSync()
    expect(mounted.commands.at(-1)).toBe('zoom:400')
    // the slider's ends
    slider().dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    expect(mounted.commands.at(-1)).toBe('zoom:10')
  })

  it('the shortcuts button is the last control before Zoom out and opens the list', async () => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.setAttribute('open', '')
    }
    mounted = mountChromePart(StatusBar, {}, { snapshot: { zoomPercent: 100 } })
    const controls = [
      ...document.querySelectorAll<HTMLElement>(
        '.status-right button, .status-right [role="slider"]',
      ),
    ]
    const help = controls[controls.indexOf(button('Zoom out')) - 1]!
    expect(help.hasAttribute('data-shortcuts-button')).toBe(true)
    expect(help.getAttribute('aria-label')).toBe('Keyboard shortcuts')
    // no key opens the list in Sheets: the tooltip is the name alone
    expect(help.title).toBe('Keyboard shortcuts')
    click(help)
    const list = await vi.waitFor(
      () => {
        const found = document.querySelector<HTMLElement>('[data-shortcuts-dialog]')
        expect(found).not.toBeNull()
        return found!
      },
      { timeout: 15_000 },
    )
    expect(list.querySelector('h2')?.textContent).toBe('Keyboard shortcuts')
    const bold = list.querySelector('[data-shortcut-row="bold"]')!
    expect(bold.querySelector('dt')?.textContent).toBe('Bold')
    expect(bold.querySelector('kbd')?.textContent).toMatch(/^(Ctrl\+B|⌘B)$/)
    expect(list.querySelectorAll('h3').length).toBe(10)
    list.querySelector<HTMLButtonElement>('[data-close]')!.click()
    flushSync()
    expect(document.querySelector('[data-shortcuts-dialog]')).toBeNull()
  })

  it('Sheets status bar view icons are lucide icons in 28 px buttons with the checked view', () => {
    mounted = mountChromePart(StatusBar, {})
    const views = [...document.querySelectorAll<HTMLButtonElement>('.view-switch button')]
    expect(views.map((view) => view.getAttribute('aria-label'))).toEqual([
      mounted.chrome.t('appNormalViewTip'),
      mounted.chrome.t('appPageBreakPreviewTip'),
    ])
    for (const view of views) {
      expect(view.classList.contains('status-icon-btn')).toBe(true)
      const svg = view.querySelector('svg')!
      expect(svg.getAttribute('width')).toBe('14')
      expect(svg.getAttribute('stroke-width')).toBe('2')
      expect(view.textContent?.trim()).toBe('')
    }
    expect(views[0]!.getAttribute('aria-checked')).toBe('true')
    expect(views[1]!.getAttribute('aria-checked')).toBe('false')
  })
})

describe('status bar checklist', () => {
  const menu = () => document.querySelector('.status-stats-menu')
  const contextMenu = (target: Element, init: MouseEventInit = { clientX: 40, clientY: 500 }) => {
    target.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, ...init }),
    )
    flushSync()
  }

  it('the status bar checklist opens only from the status bar and closes on an outside click', async () => {
    mounted = mountChromePart(Chrome, {}, { actions: { toggleStatusBarFunc: () => {} } })
    // a cell: Univer's grid area is a section[data-range-selector] holding the canvas
    const content = document.createElement('section')
    content.setAttribute('data-range-selector', '')
    const canvas = document.createElement('canvas')
    content.append(document.createElement('div'), canvas)
    document.querySelector('#univer-container')!.append(content)
    contextMenu(canvas)
    expect(menu()).toBeNull()
    // the status bar opens it
    const bar = document.querySelector('.status-bar')!
    contextMenu(bar)
    expect(menu()).not.toBeNull()
    expect(menu()!.querySelectorAll('[role="menuitemcheckbox"]').length).toBe(6)
    // a press outside closes it, even one the grid cancels
    const press = new MouseEvent('pointerdown', { bubbles: true, cancelable: true })
    canvas.addEventListener('pointerdown', (event) => event.preventDefault(), { once: true })
    canvas.dispatchEvent(press)
    flushSync()
    expect(menu()).toBeNull()
    // any other context menu closes it
    contextMenu(bar)
    contextMenu(canvas)
    expect(menu()).toBeNull()
    // the context-menu key on a focused status bar control opens it; Escape closes it and
    // gives focus back
    const zoomOut = button('Zoom out')
    zoomOut.focus()
    contextMenu(zoomOut, { clientX: 0, clientY: 0 })
    expect(menu()).not.toBeNull()
    await tick()
    expect(menu()!.contains(document.activeElement)).toBe(true)
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    )
    flushSync()
    expect(menu()).toBeNull()
    expect(document.activeElement).toBe(zoomOut)
  })

  it('the checklist still toggles the aggregates', () => {
    const toggled: string[] = []
    mounted = mountChromePart(
      Chrome,
      {},
      { actions: { toggleStatusBarFunc: (func: string) => void toggled.push(func) } as never },
    )
    contextMenu(document.querySelector('.status-bar')!)
    click(menu()!.querySelector('[role="menuitemcheckbox"]')!)
    expect(toggled).toEqual(['AVERAGE'])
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
    click(dialog.querySelector<HTMLButtonElement>('.gladoffice-dialog-primary')!)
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
