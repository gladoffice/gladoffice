// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The chart editor's React colour dropdown shows the suite's Svelte palette
// (docs/spec/architecture.md, Colour picker core): a swatch picks and closes, the live
// "More Colors" input applies without closing.
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ColorDropdown } from '../src/renderer/ColorDropdown'

let root: Root
let host: HTMLDivElement

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})

function open(onPick: (hex: string | null) => void, portal = true) {
  act(() =>
    root.render(
      createElement(ColorDropdown, { label: 'Series 1', value: '#ff0000', portal, onPick }),
    ),
  )
  act(() => host.querySelector<HTMLButtonElement>('.color-well')!.click())
  flushSync()
}

it('opens the shared palette in a body portal, the current colour selected', () => {
  open(vi.fn())
  const panel = document.querySelector('.sheets-color-pop-portal .gcp-palette')!
  expect(panel).not.toBeNull()
  const selected = [...panel.querySelectorAll('.gcp-swatch[aria-selected="true"]')]
  expect(selected.map((cell) => cell.getAttribute('aria-label'))).toEqual(['Red'])
})

it('a swatch picks the colour in lower case and closes the palette', () => {
  const onPick = vi.fn()
  open(onPick)
  const first = document.querySelector<HTMLButtonElement>('.gcp-swatch')!
  act(() => first.click())
  expect(onPick).toHaveBeenCalledWith('#ffffff')
  expect(document.querySelector('.gcp-palette')).toBeNull()
})

it('More Colors applies live and keeps the palette open', async () => {
  const onPick = vi.fn()
  open(onPick, false)
  // the square's parts compile on first import, which under load outlasts a short wait
  await Promise.all([
    import('@gladoffice/ui/svelte/HsvPicker.svelte'),
    import('@gladoffice/ui/svelte/HexField.svelte'),
  ])
  act(() => document.querySelector<HTMLButtonElement>('.gcp-more')!.click())
  // More Colors loads its square on first use
  await vi.waitFor(() => {
    flushSync()
    expect(document.querySelector('.gcp-hex')).not.toBeNull()
  })
  const input = document.querySelector<HTMLInputElement>('.gcp-hex')!
  act(() => {
    input.value = '#ABCDEF'
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  expect(onPick).toHaveBeenCalledWith('#abcdef')
  // the same field stays, so typing goes on
  expect(document.querySelector('.gcp-hex')).toBe(input)
})
