// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// When the kept copies are limited, and which ones the shell protects (docs/spec/shell.md,
// Recent files, A limit on the kept copies).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { OfficeFile, RecentFile } from '@gladoffice/platform'

const f = vi.hoisted(() => ({
  settings: { get: vi.fn(), set: vi.fn(async () => {}) },
  files: { recent: vi.fn(), limitCopies: vi.fn(async () => {}), notKept: vi.fn() },
}))
vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  platform: {
    settings: f.settings,
    autosave: { get: vi.fn(async () => undefined), list: vi.fn(async () => []) },
    files: f.files,
  },
}))
vi.mock('../src/lib/theme.svelte', () => ({ theme: { choice: 'light', effective: 'light' } }))
vi.mock('../src/lib/notices.svelte', () => ({ notify: vi.fn() }))
vi.mock('../src/lib/dialogs.svelte', () => ({ askConfirmAnswer: vi.fn(), askConfirm: vi.fn() }))
vi.mock('../src/lib/ui.svelte', () => ({ ui: {} }))
vi.mock('../src/i18n/runtime.svelte', () => ({ t: (key: string) => key, currentLang: () => 'en' }))
vi.mock('../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))

const GB = 1024 ** 3
const record = (id: string, size: number, away = false): RecentFile => ({
  id,
  name: `${id}.docx`,
  mimeType: '',
  lastModified: 1,
  accessedAt: 1,
  size,
  head: new Uint8Array(),
  ...(away ? { away: true as const } : {}),
})
const setLocks = (names: string[] | undefined) =>
  Object.defineProperty(navigator, 'locks', {
    value: names && {
      query: async () => ({ held: names.map((name) => ({ name })) }),
      request: async () => {},
    },
    configurable: true,
  })
const settle = () => new Promise((resolve) => setTimeout(resolve, 50))

let shell: typeof import('../src/lib/workspace.svelte')
async function list(...files: RecentFile[]) {
  f.files.recent.mockResolvedValue(files)
  await shell.refreshRecent()
  await settle()
}

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  vi.stubGlobal(
    '$state',
    Object.assign((value: unknown) => value, { raw: (value: unknown) => value }),
  )
  f.settings.get.mockImplementation(async (key: string, fallback: unknown) =>
    key === 'shell.starred'
      ? ['star']
      : key === 'shell.session'
        ? { tabs: [{ fileId: 'recovered', ownId: 'own' }, { fileId: 'restoring' }] }
        : fallback,
  )
  setLocks([])
  shell = await import('../src/lib/workspace.svelte')
  await import('../src/lib/workspace/copy-limit')
}, 60_000)
afterEach(() => {
  setLocks(undefined)
  vi.unstubAllGlobals()
})

it('only a new copy that takes the total over 1 GB sets the limit to work', async () => {
  // over it already at the start: nothing is new
  await list(record('a', 0.9 * GB), record('b', 0.2 * GB))
  await list(record('a', 0.9 * GB), record('b', 0.2 * GB))
  expect(f.files.limitCopies).not.toHaveBeenCalled()
  // under it, or over it only with files whose copy went before
  await list(record('a', 0.1 * GB), record('b', 2 * GB, true))
  await list(record('a', 0.1 * GB), record('b', 2 * GB, true), record('c', 0.8 * GB))
  expect(f.files.limitCopies).not.toHaveBeenCalled()
  await list(record('a', 0.1 * GB), record('c', 0.8 * GB), record('d', 0.2 * GB))
  await vi.waitFor(() => expect(f.files.limitCopies).toHaveBeenCalledTimes(1))
  expect(f.files.limitCopies).toHaveBeenCalledWith(GB, expect.any(Set))
})

it('starred files, tabs of any window and tabs still coming back keep their copies', async () => {
  setLocks(['gladoffice-open:viewer', 'gladoffice-file:older-app', 'another-lock'])
  const mine: OfficeFile = {
    id: 'mine',
    name: 'mine.txt',
    bytes: new Uint8Array(1),
    mimeType: '',
    lastModified: 1,
  }
  shell.createTab('code', mine)
  await list(record('star', 1))
  await list(record('star', 1), record('big', 2 * GB))
  await vi.waitFor(() => expect(f.files.limitCopies).toHaveBeenCalled())
  const [, inUse] = f.files.limitCopies.mock.calls[0] as unknown as [number, Set<string>]
  expect([...inUse].sort()).toEqual(
    ['mine', 'older-app', 'own', 'recovered', 'restoring', 'star', 'viewer'].sort(),
  )
})

it('without Web Locks nothing goes, as nothing tells what other windows show', async () => {
  setLocks(undefined)
  await list(record('a', 1))
  await list(record('a', 1), record('big', 2 * GB))
  expect(f.files.limitCopies).not.toHaveBeenCalled()
})
