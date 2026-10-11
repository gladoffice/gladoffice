// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount, type ComponentProps } from 'svelte'
import { LANGS } from '@gladoffice/i18n'
import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
import type { InkTool } from '@gladoffice/docs-core/editor/ink'
import { INK_COLORS, type InkPenSettings } from '../src/renderer/ink-controls'
import Draw from '../src/web-svelte/Draw.svelte'
import { createComponentProps } from '../src/web-svelte/component-props.svelte'

vi.mock('react', () => {
  throw new Error('Svelte drawing controls must not load React')
})
const disposers: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const dispose of disposers.splice(0)) await dispose()
  document.body.replaceChildren()
})
function setup() {
  const clear = vi.fn()
  const props: ComponentProps<typeof Draw> = createComponentProps({
    hasDoc: true,
    lang: 'en',
    tool: 'select',
    pen: { color: 'C00000', width: 2 },
    highlighter: { color: 'FFFF00', width: 10 },
    annotationCount: 0,
    onClearAll: clear,
    onTool: (tool: InkTool) => {
      props.tool = tool
    },
    onPen: (pen: InkPenSettings) => {
      props.pen = pen
    },
    onHighlighter: (pen: InkPenSettings) => {
      props.highlighter = pen
    },
  })
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(Draw, { target, props })
  disposers.push(() => unmount(component))
  flushSync()
  const button = (key: StringKey) =>
    [...target.querySelectorAll<HTMLButtonElement>('.rb-big')].find(
      (item) => item.textContent?.trim() === translate(props.lang, key),
    )!
  const color = (hex: string) =>
    target.querySelectorAll<HTMLButtonElement>('.ink-swatch')[INK_COLORS.indexOf(hex)]!
  const width = (value: number) =>
    target.querySelector<HTMLButtonElement>(
      `[aria-label="${translate(props.lang, 'ribbonPixels', { w: value })}"]`,
    )!
  return { props, button, color, width, target, clear }
}

it('Docs Svelte Draw retains independent pen settings and live language focus', async () => {
  const ui = setup()
  ui.button('ribbonPen').click()
  await tick()
  ui.color('0070C0').click()
  ui.width(5).click()
  await tick()
  expect(ui.props.pen).toEqual({ color: '0070C0', width: 5 })
  ui.button('ribbonHighlighter').click()
  await tick()
  expect(ui.target.querySelectorAll('.ink-width')).toHaveLength(3)
  ui.color('00B050').click()
  ui.width(16).click()
  await tick()
  expect(ui.props.highlighter).toEqual({ color: '00B050', width: 16 })
  expect(ui.props.pen).toEqual({ color: '0070C0', width: 5 })
  ui.button('ribbonPen').click()
  await tick()
  const selected = ui.color('0070C0')
  selected.focus()
  for (const lang of LANGS) {
    ui.props.lang = lang
    await tick()
    expect(document.activeElement).toBe(selected)
    expect(ui.color('0070C0')).toBe(selected)
    expect(ui.width(5).getAttribute('aria-pressed')).toBe('true')
    expect(ui.button('ribbonPen').getAttribute('aria-pressed')).toBe('true')
  }
  ui.button('ribbonSelect').click()
  await tick()
  expect(ui.props.tool).toBe('select')
  ui.button('ribbonEraser').click()
  await tick()
  expect(ui.props.tool).toBe('eraser')
})

it('Docs Svelte Draw exposes ten ink colors and clears only a writable nonempty document', async () => {
  const ui = setup()
  expect(ui.target.querySelectorAll('.ink-swatch')).toHaveLength(10)
  // swatches are named in words, not hex codes
  const names = [...ui.target.querySelectorAll('.ink-swatch')].map((s) =>
    s.getAttribute('aria-label'),
  )
  expect(names[0]).toBe('Black')
  expect(names.every((name) => name && !name.startsWith('#'))).toBe(true)
  expect(ui.target.querySelectorAll('.ink-width')).toHaveLength(4)
  expect(ui.button('ribbonClearAll').disabled).toBe(true)
  ui.props.annotationCount = 2
  await tick()
  ui.button('ribbonClearAll').click()
  expect(ui.clear).toHaveBeenCalledOnce()
  ui.props.hasDoc = false
  await tick()
  for (const button of ui.target.querySelectorAll<HTMLButtonElement>('button'))
    expect(button.disabled).toBe(true)
  ui.button('ribbonClearAll').click()
  ui.button('ribbonPen').click()
  expect(ui.clear).toHaveBeenCalledOnce()
  expect(ui.props.tool).toBe('select')
})
