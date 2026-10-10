// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount, type ComponentProps } from 'svelte'
import { LANGS } from '@gladoffice/i18n'
import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
import type { DocsTabInfo } from '@gladoffice/docs-core/shared/ipc'
import type { ViewMode } from '../src/renderer/doc-state'
import View from '../src/web-svelte/View.svelte'
import StatusBar from '../src/web-svelte/StatusBar.svelte'
import Zoom from '../src/web-svelte/Zoom.svelte'
import WordCount from '../src/web-svelte/WordCount.svelte'
import { createComponentProps } from '../src/web-svelte/component-props.svelte'

vi.mock('react', () => {
  throw new Error('Svelte view controls must not load React')
})
const disposers: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const dispose of disposers.splice(0).reverse()) await dispose()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

function setup(status = false) {
  const fit = vi.fn()
  const dialog = vi.fn()
  const preview = vi.fn()
  const goTo = vi.fn()
  const stats = vi.fn()
  const windows = {
    openNew: vi.fn(async () => {}),
    list: vi.fn(async (): Promise<DocsTabInfo[]> => []),
    focus: vi.fn(async (_id: string) => {}),
  }
  const props: ComponentProps<typeof View> & ComponentProps<typeof StatusBar> =
    createComponentProps({
      hasDoc: true,
      lang: 'en',
      zoom: 100,
      viewMode: 'print',
      readMode: false,
      showAi: false,
      darkPage: false,
      showRuler: false,
      showNav: false,
      showGrid: false,
      splitView: false,
      windowCommands: windows,
      pageInfo: { current: 2, total: 3 },
      wordCount: 42,
      status: '',
      trackChanges: false,
      trackDisabled: false,
      onZoom: (zoom: number) => {
        props.zoom = zoom
      },
      onZoomFit: fit,
      onZoomDialog: dialog,
      onPagePreview: preview,
      onViewMode: (mode: ViewMode) => {
        props.viewMode = mode
      },
      onReadMode: (value: boolean) => {
        props.readMode = value
      },
      onToggleAi: () => {
        props.showAi = !props.showAi
      },
      onDarkPage: (value: boolean) => {
        props.darkPage = value
      },
      onShowRuler: (value: boolean) => {
        props.showRuler = value
      },
      onShowNav: (value: boolean) => {
        props.showNav = value
      },
      onShowGrid: (value: boolean) => {
        props.showGrid = value
      },
      onSplitView: (value: boolean) => {
        props.splitView = value
      },
      onGoTo: goTo,
      onStats: stats,
      onTrackChanges: (value: boolean) => {
        props.trackChanges = value
      },
    })
  const target = document.body.appendChild(document.createElement('div'))
  const component = status ? mount(StatusBar, { target, props }) : mount(View, { target, props })
  let mounted = true
  const dispose = async () => {
    if (mounted) {
      mounted = false
      await unmount(component)
    }
  }
  disposers.push(dispose)
  flushSync()
  const button = (key: StringKey) =>
    [...target.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) =>
        button.textContent?.trim() === translate(props.lang, key) ||
        button.getAttribute('aria-label') === translate(props.lang, key),
    )!
  return { target, props, button, fit, dialog, preview, goTo, stats, windows, dispose }
}

it('Docs Svelte View preserves view, display and zoom commands across languages', async () => {
  const ui = setup()
  ui.button('ribbonWebLayout').click()
  await tick()
  expect(ui.props.viewMode).toBe('web')
  expect(ui.button('ribbonPagePreview').disabled).toBe(true)
  ui.button('ribbonWebLayout').click()
  await tick()
  expect(ui.props.viewMode).toBe('print')
  ui.button('ribbonOutlineView').click()
  await tick()
  expect(ui.props.viewMode).toBe('outline')
  ui.button('ribbonReadMode').click()
  await tick()
  expect(ui.props.readMode).toBe(true)
  ui.button('ribbonPrintLayout').click()
  await tick()
  expect(ui.props.viewMode).toBe('print')
  expect(ui.props.readMode).toBe(false)
  ui.button('ribbonPagePreview').click()
  expect(ui.preview).toHaveBeenCalledOnce()
  for (const [key, prop] of [
    ['ribbonDarkMode', 'darkPage'],
    ['ribbonRuler', 'showRuler'],
    ['ribbonGridlines', 'showGrid'],
    ['ribbonNavPane', 'showNav'],
    ['ribbonSplit', 'splitView'],
  ] as const) {
    ui.button(key).click()
    await tick()
    expect(ui.props[prop]).toBe(true)
    expect(ui.button(key).getAttribute('aria-pressed')).toBe('true')
    ui.button(key).click()
    await tick()
    expect(ui.props[prop]).toBe(false)
  }
  ui.button('ribbonZoomIn').click()
  await tick()
  expect(ui.props.zoom).toBe(110)
  ui.button('ribbonZoomOut').click()
  await tick()
  expect(ui.props.zoom).toBe(100)
  ui.props.zoom = 500
  await tick()
  ui.button('ribbonZoomIn').click()
  expect(ui.props.zoom).toBe(500)
  ui.props.zoom = 10
  await tick()
  ui.button('ribbonZoomOut').click()
  expect(ui.props.zoom).toBe(10)
  ui.button('ribbonZoom100Tip').click()
  expect(ui.props.zoom).toBe(100)
  ui.button('ribbonPageWidth').click()
  expect(ui.fit).toHaveBeenLastCalledWith('width')
  ui.button('ribbonWholePage').click()
  expect(ui.fit).toHaveBeenLastCalledWith('page')
  ui.button('ribbonZoomDialog').click()
  expect(ui.dialog).toHaveBeenCalledOnce()
  const focused = ui.button('ribbonRuler')
  focused.focus()
  for (const lang of LANGS) {
    ui.props.lang = lang
    await tick()
    expect(ui.button('ribbonRuler')).toBe(focused)
    expect(document.activeElement).toBe(focused)
  }
  ui.props.hasDoc = false
  await tick()
  for (const key of ['ribbonPrintLayout', 'ribbonZoomIn', 'ribbonRuler', 'ribbonSplit'] as const)
    expect(ui.button(key).disabled).toBe(true)
})

it('Docs Svelte View ignores stale window lists and dismisses its menu', async () => {
  const ui = setup()
  let resolve!: (tabs: DocsTabInfo[]) => void
  ui.windows.list.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done
      }),
  )
  const trigger = ui.button('ribbonSwitchTabs')
  trigger.click()
  await tick()
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }))
  resolve([{ id: 'stale', title: 'Old window', focused: false }])
  await tick()
  await tick()
  expect(ui.target.querySelector('.layout-menu')).toBeNull()
  ui.windows.list.mockResolvedValue([
    { id: 'a', title: 'Alpha', focused: true },
    { id: 'b', title: 'Beta', focused: false },
  ])
  trigger.click()
  await tick()
  await tick()
  const beta = [...ui.target.querySelectorAll<HTMLButtonElement>('.layout-menu button')].find(
    (button) => button.textContent?.trim() === 'Beta',
  )!
  beta.click()
  await tick()
  expect(ui.windows.focus).toHaveBeenCalledWith('b')
  expect(ui.target.querySelector('.layout-menu')).toBeNull()
  trigger.click()
  await tick()
  await tick()
  document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
  await tick()
  expect(ui.target.querySelector('.layout-menu')).toBeNull()
  trigger.click()
  await tick()
  await tick()
  window.dispatchEvent(new Event('blur'))
  await tick()
  expect(ui.target.querySelector('.layout-menu')).toBeNull()
  ui.button('ribbonNewTab').click()
  expect(ui.windows.openNew).toHaveBeenCalledOnce()
  ui.windows.list.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done
      }),
  )
  trigger.click()
  await tick()
  await ui.dispose()
  resolve([{ id: 'late', title: 'Late window', focused: false }])
  await tick()
  expect(ui.target.children).toHaveLength(0)
})

it('Docs Svelte status bar preserves navigation, statistics and protected tracking', async () => {
  const ui = setup(true)
  const page = ui.target.querySelector<HTMLButtonElement>('.status-page')!
  const words = ui.target.querySelector<HTMLButtonElement>('.status-wordcount')!
  const tracking = ui.target.querySelector<HTMLButtonElement>('.status-track')!
  expect(page.textContent).toBe('Page 2 of 3')
  expect(words.textContent).toContain('42')
  page.click()
  words.click()
  expect(ui.goTo).toHaveBeenCalledOnce()
  expect(ui.stats).toHaveBeenCalledOnce()
  tracking.click()
  await tick()
  expect(ui.props.trackChanges).toBe(true)
  ui.props.trackDisabled = true
  await tick()
  tracking.click()
  expect(ui.props.trackChanges).toBe(true)
  expect(tracking.disabled).toBe(true)
  ui.button('ribbonWebLayout').click()
  await tick()
  expect(ui.props.viewMode).toBe('web')
  ui.button('ribbonOutlineView').click()
  await tick()
  expect(ui.props.viewMode).toBe('outline')
  ui.button('ribbonReadMode').click()
  await tick()
  expect(ui.props.readMode).toBe(true)
  ui.button('ribbonPrintLayout').click()
  await tick()
  expect(ui.props.readMode).toBe(false)
  const zoom = ui.target.querySelector<HTMLButtonElement>('.zoom-value')!
  zoom.click()
  expect(ui.dialog).toHaveBeenCalledOnce()
  zoom.focus()
  for (const lang of LANGS) {
    ui.props.lang = lang
    await tick()
    expect(document.activeElement).toBe(zoom)
  }
  ui.props.hasDoc = false
  await tick()
  expect(ui.target.querySelector('.status-page')).toBeNull()
  expect(zoom.disabled).toBe(true)
  for (const status of ['Opened Report.docx', 'Saved', 'Warning: missing fonts']) {
    ui.props.status = status
    await tick()
    expect(ui.target.querySelector('.status-msg')?.textContent).toBe(` — ${status}`)
  }
})

it('Docs Svelte Word Count retains every statistic and modal focus across languages', async () => {
  const opener = document.body.appendChild(document.createElement('button'))
  opener.focus()
  const close = vi.fn()
  const stats = {
    pages: 3,
    words: 42,
    asianChars: 7,
    nonAsianWords: 35,
    charsNoSpace: 99,
    charsWithSpace: 123,
    paragraphs: 6,
    lines: 10,
  }
  const props: ComponentProps<typeof WordCount> = createComponentProps({
    stats,
    lang: 'en',
    onClose: close,
  })
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(WordCount, { target, props })
  let mounted = true
  const dispose = async () => {
    if (mounted) {
      mounted = false
      await unmount(component)
    }
  }
  disposers.push(dispose)
  flushSync()
  const button = target.querySelector<HTMLButtonElement>('button')!
  for (const lang of LANGS) {
    props.lang = lang
    await tick()
    expect(
      [...target.querySelectorAll('tr td:last-child')].map((cell) => Number(cell.textContent)),
    ).toEqual(Object.values(stats))
    expect(document.activeElement).toBe(button)
    expect(button.textContent).toBe(translate(lang, 'appClose'))
  }
  const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
  button.dispatchEvent(tab)
  expect(tab.defaultPrevented).toBe(true)
  expect(document.activeElement).toBe(button)
  button.click()
  expect(close).toHaveBeenCalledOnce()
  await dispose()
  expect(document.activeElement).toBe(opener)
})

function zoomDialog(initial = 135) {
  const opener = document.body.appendChild(document.createElement('button'))
  opener.focus()
  const apply = vi.fn()
  const close = vi.fn()
  const props: ComponentProps<typeof Zoom> = createComponentProps({
    zoom: initial,
    lang: 'en',
    fitValue: (mode: 'width' | 'text' | 'page') => ({ width: 110, text: 145, page: 55 })[mode],
    onApply: apply,
    onClose: close,
  })
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(Zoom, { target, props })
  disposers.push(() => unmount(component))
  flushSync()
  const percent = target.querySelector<HTMLInputElement>('input[type=number]')!
  const button = (key: 'ribbonOk' | 'ribbonCancel') =>
    [...target.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => button.textContent?.trim() === translate(props.lang, key),
    )!
  const input = (text: string) => {
    percent.value = text
    percent.dispatchEvent(new Event('input', { bubbles: true }))
  }
  return { props, target, opener, apply, close, percent, input, button }
}
it.each([
  ['900', 500],
  ['-1', 10],
  ['', 135],
  ['125.6', 126],
])('Docs Svelte Zoom clamps custom percent %s', async (value, expected) => {
  const ui = zoomDialog()
  ui.input(value)
  await tick()
  ui.button('ribbonOk').click()
  expect(ui.apply).toHaveBeenCalledWith(expected)
  expect(ui.close).toHaveBeenCalledOnce()
})
it('Docs Svelte Zoom preserves drafts, fit modes, limits and modal focus', async () => {
  const ui = zoomDialog()
  ui.percent.focus()
  ui.input('175')
  await tick()
  for (const lang of LANGS) {
    ui.props.lang = lang
    await tick()
    expect(ui.percent.value).toBe('175')
    expect(document.activeElement).toBe(ui.percent)
  }
  ui.props.lang = 'en'
  await tick()
  for (const [label, value] of [
    ['Page Width', '110'],
    ['Text width', '145'],
    ['One Page', '55'],
  ] as const) {
    const radio = [...ui.target.querySelectorAll<HTMLLabelElement>('label')]
      .find((item) => item.textContent?.trim() === label)!
      .querySelector<HTMLInputElement>('input')!
    radio.click()
    await tick()
    expect(ui.percent.value).toBe(value)
  }
  ui.button('ribbonOk').click()
  expect(ui.apply).toHaveBeenCalledWith('page')
  ui.apply.mockClear()
  ui.button('ribbonCancel').click()
  expect(ui.apply).not.toHaveBeenCalled()
  ui.close.mockClear()
  ui.percent.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
  )
  expect(ui.close).toHaveBeenCalledOnce()
})
