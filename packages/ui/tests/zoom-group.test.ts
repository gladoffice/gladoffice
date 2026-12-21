// SPDX-License-Identifier: Apache-2.0
/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import ZoomGroup from '../src/svelte/ZoomGroup.svelte'

// docs/spec/editors.md, Status bar zoom group; docs/spec/shell.md, Units inside number fields
const dispose: (() => void)[] = []
afterEach(() => {
  for (const cleanup of dispose.splice(0)) cleanup()
  document.body.replaceChildren()
})

async function edit() {
  const target = document.body.appendChild(document.createElement('div'))
  const onZoomTo = vi.fn()
  const component = mount(ZoomGroup, {
    target,
    props: {
      zoom: 1,
      min: 0.1,
      max: 4,
      labels: { zoom: 'Zoom', zoomOut: 'Zoom out', zoomIn: 'Zoom in', zoomLevel: 'Zoom level' },
      tip: (label: string) => ({ title: label }),
      onZoomTo,
      onZoomOut: () => {},
      onZoomIn: () => {},
    },
  })
  dispose.push(() => void unmount(component))
  flushSync()
  target.querySelector<HTMLButtonElement>('[data-zoom-percent]')!.click()
  await tick()
  flushSync()
  const field = target.querySelector<HTMLInputElement>('[data-zoom-percent-field]')!
  return { target, field, onZoomTo }
}

function enter(field: HTMLInputElement, text: string) {
  field.value = text
  field.dispatchEvent(new Event('input', { bubbles: true }))
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  flushSync()
}

it('the zoom field keeps its % while editing and reads only a percentage', async () => {
  const first = await edit()
  let { field, onZoomTo } = first
  const unit = document.getElementById(field.getAttribute('aria-describedby') ?? '')
  expect(unit?.textContent).toBe('%')
  expect(field.value).toBe('100')
  enter(field, '50px')
  expect(onZoomTo).not.toHaveBeenCalled()
  first.target.remove()
  ;({ field, onZoomTo } = await edit())
  enter(field, '+50 %')
  expect(onZoomTo).toHaveBeenLastCalledWith(0.5)
  ;({ field, onZoomTo } = await edit())
  enter(field, '75')
  expect(onZoomTo).toHaveBeenLastCalledWith(0.75)
  ;({ field, onZoomTo } = await edit())
  enter(field, '１５０％')
  expect(onZoomTo).toHaveBeenLastCalledWith(1.5)
})
