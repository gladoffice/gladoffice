// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Busy before the walk has loaded (docs/spec/image-editor.md, Busy). A file of its own: the
// editor keeps the loaded walk for the whole page, so this needs a page where it has not loaded.
import { waitFor } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mountEditor, stubBrowser } from './harness'

type Held = { hold(owner: string): void; release(owner: string): void }

beforeEach(() => stubBrowser())
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

it('a hold makes the editor inert in the same frame, before the walk that frees the notice has loaded', async () => {
  const { root, component } = mountEditor()
  const ctx = (component as unknown as { context(): Held }).context()
  ctx.hold('agent')
  // no await: the walk's chunk cannot have arrived yet. jsdom has no `inert`, so the property
  // the editor sets is what is checked
  flushSync()
  expect(root.inert).toBe(true)
  await waitFor(() => expect(root.inert).toBe(false))
  expect(root.querySelector('.pe-notices')!.closest('[inert]')).toBeNull()
  expect(root.querySelector('[inert]')).not.toBeNull()
  ctx.release('agent')
  flushSync()
  // once loaded, a hold never inerts the root, which would drop the focused dialog's focus
  ctx.hold('agent')
  flushSync()
  expect(root.inert).toBe(false)
  ctx.release('agent')
  flushSync()
  expect(root.inert).toBe(false)
})

it('a hold gives the focus back where it was when it ends', () => {
  const { root, component } = mountEditor()
  const ctx = (component as unknown as { context(): Held }).context()
  // a field the person types in (the command search's, opened as the editor starts) when a
  // background recovery copy takes the hold
  const field = root.querySelector<HTMLInputElement>('input')!
  field.focus()
  ctx.hold('save')
  flushSync()
  // the browser takes the focus from what turns inert; jsdom has no inert, so it is done here
  field.blur()
  ctx.release('save')
  flushSync()
  expect(document.activeElement).toBe(field)
  // a focus the person moved meanwhile stays where it is
  ctx.hold('save')
  flushSync()
  const outside = document.body.appendChild(document.createElement('button'))
  outside.focus()
  ctx.release('save')
  flushSync()
  expect(document.activeElement).toBe(outside)
})
