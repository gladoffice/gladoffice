// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Parts of the artboard editor load when they are first shown (docs/spec/editors/design.md,
// First open): LazyPart renders nothing until its part has loaded, loads it once, keeps it
// mounted afterwards, and reports a failed load.
import { flushSync } from 'svelte'
import { render } from '@testing-library/svelte'
import { lazyPart } from '@gladoffice/ui/svelte/lazy-part'
import { afterEach, expect, it, vi } from 'vitest'
import LazyPart from './LazyPart.svelte'
import Probe from './LazyPart.probe.svelte'
import { clearToast, lastToast } from '../../dev/src/toasts'

afterEach(() => {
  document.body.replaceChildren()
  clearToast()
})

const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve()
  flushSync()
}

it('a lazy part loads once when first shown and stays mounted', async () => {
  const importer = vi.fn(async () => ({ default: Probe }))
  const part = lazyPart(importer)
  const view = render(LazyPart, { part, when: false, label: 'probe' })
  await settle()
  expect(importer).not.toHaveBeenCalled()
  expect(document.querySelector('[data-probe]')).toBeNull()

  await view.rerender({ part, when: true, label: 'probe' })
  await settle()
  expect(importer).toHaveBeenCalledTimes(1)
  expect(document.querySelector('[data-probe]')?.textContent).toBe('probe')

  // closed again, it keeps its state as a statically imported part did
  await view.rerender({ part, when: false, label: 'probe' })
  await view.rerender({ part, when: true, label: 'again' })
  await settle()
  expect(importer).toHaveBeenCalledTimes(1)
  expect(document.querySelectorAll('[data-probe]')).toHaveLength(1)
  expect(document.querySelector('[data-probe]')?.textContent).toBe('again')
})

it('a failed load is reported and tried again', async () => {
  const importer = vi
    .fn<() => Promise<{ default: typeof Probe }>>()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({ default: Probe })
  const part = lazyPart(importer)
  const view = render(LazyPart, { part, when: true, label: 'probe' })
  await settle()
  expect(lastToast()?.text).toBe('offline')
  expect(document.querySelector('[data-probe]')).toBeNull()

  await view.rerender({ part, when: false, label: 'probe' })
  await view.rerender({ part, when: true, label: 'probe' })
  await settle()
  expect(importer).toHaveBeenCalledTimes(2)
  expect(document.querySelector('[data-probe]')).not.toBeNull()
})
