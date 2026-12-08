// SPDX-License-Identifier: Apache-2.0
// The status bar's view icons and zoom group (docs/spec/editors.md, Docs and Sheets status
// bar icons and zoom group).
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount, type ComponentProps } from 'svelte'
import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
import type { ViewMode } from '../src/renderer/doc-state'
import StatusBar from '../src/web-svelte/StatusBar.svelte'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'

const disposers: (() => void)[] = []
afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose()
  document.body.replaceChildren()
})

function setup(zoom = 100) {
  const fit = vi.fn()
  const shortcuts = vi.fn()
  const props: ComponentProps<typeof StatusBar> = createComponentProps({
    hasDoc: true,
    lang: 'en',
    zoom,
    viewMode: 'print' as ViewMode,
    readMode: false,
    pageInfo: { current: 1, total: 2 },
    wordCount: 3,
    status: '',
    trackChanges: false,
    trackDisabled: false,
    onGoTo: () => {},
    onStats: () => {},
    onTrackChanges: () => {},
    onViewMode: (mode: ViewMode) => {
      props.viewMode = mode
    },
    onReadMode: (value: boolean) => {
      props.readMode = value
    },
    onZoom: (value: number) => {
      props.zoom = value
    },
    onZoomFit: fit,
    onShortcuts: shortcuts,
  })
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(StatusBar, { target, props })
  disposers.push(() => void unmount(component))
  flushSync()
  const named = (key: StringKey) =>
    [...target.querySelectorAll<HTMLElement>('[aria-label]')].find(
      (el) => el.getAttribute('aria-label') === translate('en', key),
    )!
  return { target, props, fit, shortcuts, named }
}

it('Docs status bar view icons are lucide icons in 28 px buttons with the pressed view', async () => {
  const ui = setup()
  const views = [...ui.target.querySelectorAll<HTMLButtonElement>('.status-views button')]
  expect(views.map((view) => view.getAttribute('aria-label'))).toEqual(
    (['ribbonPrintLayout', 'ribbonWebLayout', 'ribbonOutlineView', 'ribbonReadMode'] as const).map(
      (key) => translate('en', key),
    ),
  )
  for (const view of views) {
    expect(view.classList.contains('status-icon-btn')).toBe(true)
    expect(view.getAttribute('data-tip')).toBe(view.getAttribute('aria-label'))
    const svg = view.querySelector('svg')!
    expect(svg.getAttribute('viewBox')).toBe('0 0 24 24')
    expect(svg.getAttribute('width')).toBe('14')
    expect(svg.getAttribute('stroke-width')).toBe('2')
  }
  expect(views.map((view) => view.getAttribute('aria-pressed'))).toEqual([
    'true',
    'false',
    'false',
    'false',
  ])
  views[1]!.click()
  await tick()
  expect(ui.props.viewMode).toBe('web')
  expect(views[1]!.getAttribute('aria-pressed')).toBe('true')
})

it('Docs status bar zoom group reads zoom out, slider, zoom in, percentage, fit width, fit width & height', () => {
  const ui = setup()
  const group = ui.target.querySelector<HTMLElement>('[data-zoom-group]')!
  const controls = [...group.querySelectorAll<HTMLElement>('button, [role="slider"]')]
  expect(controls.map((control) => control.getAttribute('aria-label'))).toEqual(
    (
      [
        'ribbonZoomOut',
        'ribbonZoomDialog',
        'ribbonZoomIn',
        'ribbonZoomLevel',
        'ribbonFitWidth',
        'ribbonFitWidthHeight',
      ] as const
    ).map((key) =>
      // the percentage's name also says the percentage it shows
      key === 'ribbonZoomLevel'
        ? expect.stringMatching(new RegExp(`^${translate('en', key)} \\d+%$`))
        : translate('en', key),
    ),
  )
  for (const control of controls) {
    expect(control.getAttribute('aria-label')!.startsWith(control.getAttribute('data-tip')!)).toBe(
      true,
    )
    // Docs' Ctrl+0 and Ctrl+Alt+0 are taken, so the fits show no shortcut
    expect(control.hasAttribute('data-tip-kbd')).toBe(false)
  }
  const slider = ui.named('ribbonZoomDialog')
  expect(slider.getAttribute('aria-valuemin')).toBe('10')
  expect(slider.getAttribute('aria-valuemax')).toBe('500')
  expect(slider.getAttribute('aria-valuenow')).toBe('100')
})

it('Docs status bar zoom steps ten points and the percentage is edited in place within 10–500 %', async () => {
  const ui = setup(135)
  ui.named('ribbonZoomOut').click()
  expect(ui.props.zoom).toBe(125)
  ui.named('ribbonZoomIn').click()
  ui.named('ribbonZoomIn').click()
  expect(ui.props.zoom).toBe(145)
  await tick()
  const slider = ui.named('ribbonZoomDialog')
  slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
  expect(ui.props.zoom).toBe(135)
  slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
  expect(ui.props.zoom).toBe(500)
  await tick()
  ui.target.querySelector<HTMLButtonElement>('[data-zoom-percent]')!.click()
  const field = await vi.waitFor(() => {
    const input = ui.target.querySelector<HTMLInputElement>('[data-zoom-percent-field]')!
    expect(document.activeElement).toBe(input)
    return input
  })
  field.value = '5'
  field.dispatchEvent(new Event('input', { bubbles: true }))
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  expect(ui.props.zoom).toBe(10)
  // a typed % reads; another unit is no zoom
  for (const [text, zoom] of [
    ['80 %', 80],
    ['50px', 80],
  ] as const) {
    await tick()
    ui.target.querySelector<HTMLButtonElement>('[data-zoom-percent]')!.click()
    const input = await vi.waitFor(() => {
      const found = ui.target.querySelector<HTMLInputElement>('[data-zoom-percent-field]')!
      expect(document.activeElement).toBe(found)
      return found
    })
    input.value = text
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(ui.props.zoom, text).toBe(zoom)
  }
})

it('Docs status bar fit buttons fit the page width and the whole page', () => {
  const ui = setup()
  ui.named('ribbonFitWidth').click()
  expect(ui.fit).toHaveBeenLastCalledWith('width')
  ui.named('ribbonFitWidthHeight').click()
  expect(ui.fit).toHaveBeenLastCalledWith('page')
})

it('the status message is a live region that is there before any message', async () => {
  const { props, target } = setup()
  // a live region announces and paints changes only when it exists before them
  const region = target.querySelector('[role="status"]')
  expect(region).not.toBeNull()
  expect(region!.textContent).toBe('')
  props.status = 'Exporting HTML…'
  await tick()
  expect(target.querySelector('[role="status"]')).toBe(region)
  expect(region!.textContent).toContain('Exporting HTML…')
})

it('the shortcuts button is the last control before Zoom out', () => {
  const ui = setup()
  const controls = [
    ...ui.target.querySelectorAll<HTMLElement>(
      '.status-right button, .status-right [role="slider"]',
    ),
  ]
  const zoomOut = controls.indexOf(ui.named('ribbonZoomOut'))
  const button = controls[zoomOut - 1]!
  expect(button.hasAttribute('data-shortcuts-button')).toBe(true)
  expect(button.getAttribute('aria-label')).toBe(translate('en', 'appScTitle'))
  expect(button.title).toMatch(/^Keyboard Shortcuts \((Ctrl\+\/|⌘\/)\)$/)
  button.click()
  expect(ui.shortcuts).toHaveBeenCalledOnce()
})
