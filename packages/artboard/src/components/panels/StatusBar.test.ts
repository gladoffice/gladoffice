// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The status bar's zoom group (docs/spec/editors.md, Status bar zoom group).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { editor, MAX_ZOOM, MIN_ZOOM } from '../../store/editorStore.svelte'
import { createDocument } from '../../utils/factory'
import { ui } from '../uiState.svelte'
import StatusBar from './StatusBar.svelte'

beforeEach(() => {
  editor.loadDoc(createDocument({ width: 1000, height: 800 }))
  editor.viewportSize = { width: 1112, height: 912 }
  editor.setViewport(0.49, { x: 0, y: 0 })
  render(StatusBar)
  flushSync()
})

afterEach(() => {
  ui.presenting = false
  document.body.replaceChildren()
})

const zoomGroup = () => document.querySelector<HTMLElement>('[data-zoom-group]')!
const slider = () => zoomGroup().querySelector<HTMLElement>('[role="slider"]')!
const percent = () => zoomGroup().querySelector<HTMLButtonElement>('[data-zoom-percent]')!
const field = () => zoomGroup().querySelector<HTMLInputElement>('[data-zoom-percent-field]')
const key = (el: HTMLElement, k: string) => {
  fireEvent.keyDown(el, { key: k })
  flushSync()
}

it('the status bar zoom group reads keyboard shortcuts, Present, zoom out, slider, zoom in, percentage, fit width, fit page', () => {
  const names = [...zoomGroup().querySelectorAll<HTMLElement>('button, [role="slider"]')].map(
    (el) => el.getAttribute('aria-label') ?? el.textContent?.trim(),
  )
  expect(names).toEqual([
    'Keyboard shortcuts',
    'Present',
    'Zoom out',
    'Zoom',
    'Zoom in',
    expect.stringMatching(/^Zoom level \d+%$/),
    'Fit width',
    'Fit width & height',
  ])
  for (const el of zoomGroup().querySelectorAll<HTMLElement>('button, [role="slider"]'))
    expect(el.title).not.toBe('')
  expect(zoomGroup().querySelector('[aria-label="Present"]')!.getAttribute('title')).toBe(
    'Present full screen (Ctrl+Alt+P)',
  )
  expect(percent().textContent?.trim()).toBe('49%')
})

it('Present follows the shortcuts button and is the last control before Zoom out', async () => {
  const controls = [
    ...document.querySelectorAll<HTMLElement>('.status-bar button, .status-bar [role="slider"]'),
  ]
  const zoomOut = controls.findIndex((el) => el.getAttribute('aria-label') === 'Zoom out')
  expect(controls[zoomOut - 1]!.hasAttribute('data-status-present')).toBe(true)
  const button = controls[zoomOut - 2]!
  expect(button.hasAttribute('data-shortcuts-button')).toBe(true)
  expect(button.title).toBe('Keyboard shortcuts (?)')
  expect(document.querySelectorAll('[data-shortcuts-button]')).toHaveLength(1)
  await fireEvent.click(button)
  expect(ui.dialog).toBe('shortcuts')
  ui.dialog = null
})

it('Present in the status bar starts the show like the top bar', async () => {
  await fireEvent.click(zoomGroup().querySelector('[aria-label="Present"]')!)
  expect(ui.presenting).toBe(true)
})

it('the zoom slider puts 100 % at its centre and snaps to it', async () => {
  const s = slider()
  expect(s.getAttribute('aria-valuemin')).toBe(String(MIN_ZOOM * 100))
  expect(s.getAttribute('aria-valuemax')).toBe(String(MAX_ZOOM * 100))
  expect(s.getAttribute('aria-valuenow')).toBe('49')
  expect(s.getAttribute('aria-valuetext')).toBe('49%')
  const track = s.querySelector<HTMLElement>('[data-zoom-track]')!
  track.getBoundingClientRect = () => ({ left: 100, width: 100, top: 0, height: 10 }) as DOMRect
  // a press just right of the centre tick snaps to 100 %
  await fireEvent.pointerDown(s, { clientX: 152, pointerId: 1, button: 0 })
  flushSync()
  expect(editor.zoom).toBe(1)
  expect(s.getAttribute('aria-valuetext')).toBe('100%')
  // the far right end is the maximum
  await fireEvent.pointerMove(s, { clientX: 200, pointerId: 1, buttons: 1 })
  flushSync()
  expect(editor.zoom).toBe(MAX_ZOOM)
  await fireEvent.pointerUp(s, { pointerId: 1 })
})

it('the zoom slider steps with the arrow keys and goes to the ends with Home and End', () => {
  const s = slider()
  key(s, 'ArrowRight')
  expect(editor.zoom).toBeCloseTo(0.49 * 1.2)
  key(s, 'ArrowDown')
  key(s, 'ArrowLeft')
  expect(editor.zoom).toBeCloseTo(0.49 / 1.2)
  key(s, 'End')
  expect(editor.zoom).toBe(MAX_ZOOM)
  key(s, 'Home')
  expect(editor.zoom).toBe(MIN_ZOOM)
  // the slider's arrows never reach the editor's shortcuts
  let reached = false
  const onKey = () => (reached = true)
  window.addEventListener('keydown', onKey)
  key(s, 'ArrowUp')
  window.removeEventListener('keydown', onKey)
  expect(reached).toBe(false)
})

it('the zoom percentage is edited in place and clamped', async () => {
  await fireEvent.click(percent())
  flushSync()
  const input = field()!
  expect(input).not.toBeNull()
  expect(document.activeElement).toBe(input)
  expect(input.value).toBe('49')
  await fireEvent.input(input, { target: { value: '150' } })
  key(input, 'Enter')
  expect(editor.zoom).toBe(1.5)
  expect(field()).toBeNull()
  expect(percent().textContent?.trim()).toBe('150%')
  await fireEvent.click(percent())
  flushSync()
  await fireEvent.input(field()!, { target: { value: '9000' } })
  key(field()!, 'Enter')
  expect(editor.zoom).toBe(MAX_ZOOM)
  // leaving with a new number applies it
  await fireEvent.click(percent())
  flushSync()
  await fireEvent.input(field()!, { target: { value: '100' } })
  await fireEvent.blur(field()!)
  flushSync()
  expect(editor.zoom).toBe(1)
})

it('Escape restores the zoom percentage', async () => {
  await fireEvent.click(percent())
  flushSync()
  await fireEvent.input(field()!, { target: { value: '300' } })
  key(field()!, 'Escape')
  expect(field()).toBeNull()
  expect(editor.zoom).toBe(0.49)
  expect(percent().textContent?.trim()).toBe('49%')
  // no number restores too
  await fireEvent.click(percent())
  flushSync()
  await fireEvent.input(field()!, { target: { value: 'abc' } })
  await fireEvent.blur(field()!)
  flushSync()
  expect(editor.zoom).toBe(0.49)
})

it('the fit tooltips show their shortcuts', () => {
  const title = (name: string) =>
    [...zoomGroup().querySelectorAll('button')]
      .find((b) => b.getAttribute('aria-label') === name)!
      .getAttribute('title')
  // jsdom is no Mac: Ctrl and Alt
  expect(title('Fit width')).toBe('Fit width (Ctrl+Alt+0)')
  expect(title('Fit width & height')).toBe('Fit width & height (Ctrl+0)')
})

it("a website's status bar offers Fit viewport between Fit width and Fit width & height", async () => {
  document.body.replaceChildren()
  editor.loadDoc({ ...createDocument({ width: 1440, height: 3000 }), kind: 'site' as const })
  editor.setViewport(2, { x: 0, y: 0 })
  render(StatusBar)
  flushSync()
  const buttons = [...zoomGroup().querySelectorAll('button')]
  const names = buttons.map((b) => b.getAttribute('aria-label'))
  expect(names.slice(-3)).toEqual(['Fit width', 'Fit viewport', 'Fit width & height'])
  const fit = buttons.find((b) => b.getAttribute('aria-label') === 'Fit viewport')!
  expect(fit.getAttribute('title')).toBe('Fit viewport (Ctrl+Alt+2)')
  expect(fit.dataset.command).toBe('zoom.fit-viewport')
  await fireEvent.click(fit)
  expect(editor.fitMode).toBe('viewport')
})

it('a design offers no Fit viewport', () => {
  expect(zoomGroup().querySelector('[data-command="zoom.fit-viewport"]')).toBeNull()
})
