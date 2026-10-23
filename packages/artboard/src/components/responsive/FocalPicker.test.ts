// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Set focal point by keyboard (docs/spec/editors.md, Auto layout and breakpoints).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it } from 'vitest'
import { editor, findElement } from '../../store/editorStore.svelte'
import { createDocument, createImage } from '../../utils/factory'
import { preview } from './preview.svelte'
import FocalPicker from './FocalPicker.svelte'

afterEach(() => {
  preview.reset()
  document.body.replaceChildren()
})

it('takes the focus, moves with the arrow keys and sets the point with Enter', async () => {
  const doc = { ...createDocument({ width: 1440, height: 900 }), kind: 'site' as const }
  const img = createImage({ id: 'pic', width: 400, height: 400, naturalAspect: 1 })
  doc.pages[0]!.elements = [img]
  editor.loadDoc(doc)
  editor.selection = ['pic']
  preview.focalPick = 'pic'
  render(FocalPicker)
  flushSync()
  const picker = document.querySelector<HTMLElement>('[data-focal-picker]')!
  expect(document.activeElement).toBe(picker)
  expect(picker.tabIndex).toBe(0)
  for (let i = 0; i < 4; i++) await fireEvent.keyDown(picker, { key: 'ArrowRight' })
  await fireEvent.keyDown(picker, { key: 'ArrowUp' })
  await fireEvent.keyDown(picker, { key: 'Enter' })
  expect(preview.focalPick).toBeNull()
  const out = findElement(editor.page, 'pic') as typeof img
  // a square picture in a square box: the focal point is the crop pan itself
  expect([out.cropX, out.cropY]).toEqual([0.7, 0.45])
})
