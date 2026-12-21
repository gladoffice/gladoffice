// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The width switch's size fields (docs/spec/editors/website-app.md, Width preview).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument } from '../../utils/factory'
import { MAX_PREVIEW, MAX_PREVIEW_HEIGHT, MIN_PREVIEW, preview } from './preview.svelte'
import WidthSwitch from './WidthSwitch.svelte'

beforeEach(() => {
  editor.loadDoc({ ...createDocument({ width: 1440, height: 3000 }), kind: 'site' as const })
  editor.zoom = 0.4
  preview.show(1440, 900)
  render(WidthSwitch)
  flushSync()
})

afterEach(() => {
  preview.reset()
  document.body.replaceChildren()
})

const field = (name: 'Preview width' | 'Preview height') =>
  document.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`)!

async function type(input: HTMLInputElement, value: string, end: 'Enter' | 'blur' | 'Escape') {
  input.focus()
  await fireEvent.input(input, { target: { value } })
  if (end === 'blur') await fireEvent.blur(input)
  else await fireEvent.keyDown(input, { key: end })
  flushSync()
}

it('the size fields apply a typed width and height, clamped', async () => {
  expect([field('Preview width').value, field('Preview height').value]).toEqual(['1440', '900'])
  await type(field('Preview width'), '1186', 'Enter')
  expect(preview.width).toBe(1186)
  await type(field('Preview height'), '700', 'blur')
  expect(preview.height).toBe(700)
  await type(field('Preview height'), '８００', 'Enter')
  expect(preview.height).toBe(800)
  await type(field('Preview width'), '50', 'Enter')
  expect(preview.width).toBe(MIN_PREVIEW)
  expect(field('Preview width').value).toBe(String(MIN_PREVIEW))
  await type(field('Preview width'), '99999', 'blur')
  expect(preview.width).toBe(MAX_PREVIEW)
  await type(field('Preview height'), '99999', 'Enter')
  expect(preview.height).toBe(MAX_PREVIEW_HEIGHT)
  // typing a size never changes the zoom
  expect(editor.zoom).toBe(0.4)
})

it('Escape restores the size fields', async () => {
  await type(field('Preview width'), '800', 'Escape')
  expect(preview.width).toBe(1440)
  expect(field('Preview width').value).toBe('1440')
  // no number restores too
  await type(field('Preview height'), 'abc', 'Enter')
  expect(preview.height).toBe(900)
  expect(field('Preview height').value).toBe('900')
})
