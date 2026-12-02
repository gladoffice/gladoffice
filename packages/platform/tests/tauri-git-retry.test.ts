// SPDX-License-Identifier: Apache-2.0
// The desktop app's git-folder calls load on first use (docs/spec/git-folder.md, Code): a
// failed load is tried again by the next call, so one failure never ends Git history for
// the session.
import { afterEach, expect, it, vi } from 'vitest'

const loads = vi.hoisted(() => ({ count: 0 }))
vi.mock('../src/tauri-git', async (original) => {
  loads.count++
  if (loads.count === 1) throw new Error('Failed to fetch dynamically imported module')
  return await original()
})

afterEach(() => {
  delete (globalThis as Record<string, unknown>).__TAURI_INTERNALS__
})

it('a failed git-folder load is tried again by the next call', async () => {
  ;(globalThis as Record<string, unknown>).__TAURI_INTERNALS__ = {
    invoke: async (command: string) => (command === 'git_folders' ? ['/w'] : null) as unknown,
    transformCallback: () => 0,
  }
  const { tauriPlatformOptions } = await import('../src/tauri')
  const git = tauriPlatformOptions().gitFolder!
  await expect(git.folders()).rejects.toThrow()
  expect(await git.folders()).toEqual(['/w'])
  expect(loads.count).toBe(2)
})
