// SPDX-License-Identifier: Apache-2.0
import { flushSync } from 'svelte'
import { mountSvelte } from './helpers/mount-svelte'
import { setMeasurementUnit } from '../src/renderer/units'
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import type { Editor } from '@tiptap/core'
import type { SectionSettings, TabStop } from '@gladoffice/docx-engine'
import Ruler from '../src/web-svelte/Ruler.svelte'

vi.mock('react', () => {
  throw new Error('Ruler tests must mount native Svelte without React')
})

const disposers: (() => void)[] = []
beforeEach(() => setMeasurementUnit('in'))
afterEach(() => {
  setMeasurementUnit(null)
  disposers
    .splice(0)
    .reverse()
    .forEach((dispose) => dispose())
  document.body.replaceChildren()
})
function setup(editable = true) {
  const stops: TabStop[] = [
    { pos: 1440, val: 'left' },
    { pos: 50, val: 'right', rel: 'margin' },
  ]
  const editor = {
    isEditable: editable,
    isDestroyed: false,
    isActive: () => false,
    getAttributes: () => ({ tabStops: JSON.stringify(stops) }),
  } as unknown as Editor
  const onTabStopsChange = vi.fn()
  const onIndentsChange = vi.fn()
  const view = mountSvelte(Ruler, {
    lang: 'en',
    editor,
    onTabStopsChange,
    onIndentsChange,
    section: { pageWidth: 12240, marginLeft: 1440, marginRight: 1440 } as SectionSettings,
  })
  const target = view.container
  disposers.push(view.cleanup)
  const ruler = target.querySelector<HTMLElement>('.ruler')!
  vi.spyOn(ruler, 'getBoundingClientRect').mockReturnValue({
    x: 100,
    left: 100,
    right: 508,
    top: 10,
    bottom: 34,
    y: 10,
    width: 408,
    height: 24,
    toJSON: () => ({}),
  })
  return { ruler, onTabStopsChange, onIndentsChange }
}
function mouse(target: EventTarget, type: string, x: number, y = 20) {
  flushSync(() =>
    target.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y })),
  )
}
it('ruler tab drags use the displayed width and preserve relative stops', () => {
  const { ruler, onTabStopsChange } = setup()
  mouse(ruler.querySelector('.ruler-tab')!, 'mousedown', 148)
  mouse(document, 'mousemove', 196)
  mouse(document, 'mouseup', 196)
  expect(onTabStopsChange.mock.calls[0]?.[0]).toEqual([
    { pos: 2880, val: 'left' },
    { pos: 50, val: 'right', rel: 'margin' },
  ])
})
it('ruler drag previews stay within their own ruler', () => {
  const first = setup()
  const second = setup()
  const firstMarker = first.ruler.querySelector<HTMLElement>('.ruler-tab')!
  const secondMarker = second.ruler.querySelector<HTMLElement>('.ruler-tab')!
  mouse(secondMarker, 'mousedown', 148)
  mouse(document, 'mousemove', 196)
  expect(firstMarker.style.left).toBe('96px')
  expect(secondMarker.style.left).toBe('192px')
  mouse(document, 'mouseup', 196)
})
it('Escape cancels ruler tab and indent drags without writing', () => {
  const { ruler, onTabStopsChange, onIndentsChange } = setup()
  for (const selector of ['.ruler-tab', '.ruler-ind-left']) {
    const marker = ruler.querySelector<HTMLElement>(selector)!
    const original = marker.style.left
    mouse(marker, 'mousedown', 148)
    mouse(document, 'mousemove', 196)
    flushSync(() =>
      document.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' })),
    )
    mouse(document, 'mouseup', 196)
    expect(marker.style.left).toBe(original)
  }
  expect(onTabStopsChange).not.toHaveBeenCalled()
  expect(onIndentsChange).not.toHaveBeenCalled()
  expect(document.querySelector('.ruler-drag-guide')).toBeNull()
})
it('read-only rulers reject pointer and keyboard mutations', () => {
  const { ruler, onTabStopsChange, onIndentsChange } = setup(false)
  mouse(ruler, 'click', 244)
  for (const selector of ['.ruler-tab', '.ruler-ind-left']) {
    const marker = ruler.querySelector<HTMLElement>(selector)!
    mouse(marker, 'mousedown', 148)
    mouse(document, 'mouseup', 196)
    flushSync(() =>
      marker.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight' })),
    )
  }
  expect(onTabStopsChange).not.toHaveBeenCalled()
  expect(onIndentsChange).not.toHaveBeenCalled()
})
