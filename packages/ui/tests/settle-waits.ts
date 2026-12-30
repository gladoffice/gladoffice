// SPDX-License-Identifier: Apache-2.0
// A wait in these tests is mostly for a part that loads on first use (Select behind a
// LazySelect, the colour palette, an editor's menu rows). Each wait first lets the dynamic
// imports in flight finish, so its clock measures the render, not the module's first transform,
// which a loaded machine stretches past any wait (the reds at load 30-50 in builds 36 and 37).
import { vi } from 'vitest'
import { PATIENCE } from './patient-waits'

const waitFor = vi.waitFor
vi.waitFor = (async (...args: Parameters<typeof waitFor>) => {
  await vi.dynamicImportSettled()
  return waitFor(...args)
}) as typeof vi.waitFor

vi.mock('@testing-library/svelte', async (original) => {
  const library = await original<typeof import('@testing-library/svelte')>()
  const settled = (async (...[callback, options]: Parameters<typeof library.waitFor>) => {
    await vi.dynamicImportSettled()
    return library.waitFor(callback, { timeout: PATIENCE, ...options })
  }) as typeof library.waitFor
  return { ...library, waitFor: settled }
})
