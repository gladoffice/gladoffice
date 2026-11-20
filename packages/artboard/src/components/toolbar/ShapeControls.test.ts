// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A shape's Border popover (docs/spec/editors/design-formatting.md, Stroke fade): Fade at end.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import type { ShapeElement } from '../../types'
import { createDocument, createShape } from '../../utils/factory'
import ContextToolbar from './ContextToolbar.svelte'

afterEach(() => document.body.replaceChildren())

it('Fade at end sets strokeFade and 0 removes it', async () => {
  editor.loadDoc(createDocument({ width: 1280, height: 720 }))
  const shape = createShape({ shapeId: 'arc', strokeWidth: 12 })
  editor.addElements([shape])
  editor.select([shape.id])
  const bar = render(ContextToolbar)
  flushSync()
  const get = () => editor.page.elements.find((e) => e.id === shape.id) as ShapeElement
  await fireEvent.click(document.querySelector<HTMLButtonElement>('button[aria-label="Border"]')!)
  flushSync()
  const field = () =>
    document.querySelector<HTMLInputElement>('input[data-command="toolbar.shape.Fade at end"]')!
  // absent: 0 %
  expect(field().value).toBe('0')
  const commit = async (value: string) => {
    field().value = value
    await fireEvent.input(field())
    await fireEvent.keyDown(field(), { key: 'Enter' })
    flushSync()
  }
  const steps = editor.past.length
  await commit('30')
  expect(get().strokeFade).toBeCloseTo(0.3)
  expect(editor.past.length - steps).toBe(1)
  await commit('0')
  expect('strokeFade' in get()).toBe(false)
  editor.undo()
  expect(get().strokeFade).toBeCloseTo(0.3)
  bar.unmount()
})
