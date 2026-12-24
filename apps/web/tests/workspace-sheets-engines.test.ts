// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A closed editor frame runs no more code, so the shell ends the native spreadsheet engines
// it started (docs/spec/native-compute.md, Sheets, Its own process).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const f = vi.hoisted(() => ({
  ended: [] as string[][],
}))
vi.mock('@gladoffice/platform/native-sheets-engines', async (original) => ({
  ...(await original<object>()),
  endSheetsEngines: vi.fn(async (ids: Set<string>) => {
    f.ended.push([...ids])
    ids.clear()
  }),
}))
vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  platform: {
    settings: { get: vi.fn(async (_key: string, fallback: unknown) => fallback), set: vi.fn() },
    autosave: {
      put: vi.fn(),
      remove: vi.fn(),
      get: vi.fn(async (): Promise<unknown> => undefined),
      list: vi.fn(async () => []),
    },
    files: { recent: vi.fn(async () => []), get: vi.fn(async () => undefined) },
  },
}))
vi.mock('../src/lib/theme.svelte', () => ({ theme: { choice: 'light', effective: 'light' } }))
vi.mock('../src/lib/notices.svelte', () => ({ notify: vi.fn() }))
vi.mock('../src/lib/dialogs.svelte', () => ({ askClose: vi.fn(async () => 'discard') }))
vi.mock('../src/lib/ui.svelte', () => ({ ui: {} }))
vi.mock('../src/i18n/runtime.svelte', () => ({ t: (key: string) => key, currentLang: () => 'en' }))
vi.mock('../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))

let workspace: typeof import('../src/lib/workspace.svelte')

beforeEach(async () => {
  vi.resetModules()
  f.ended.length = 0
  vi.stubGlobal(
    '$state',
    Object.assign((value: unknown) => value, { raw: (value: unknown) => value }),
  )
  workspace = await import('../src/lib/workspace.svelte')
})
afterEach(() => vi.unstubAllGlobals())

it('closing a tab ends the native spreadsheet engines its frame started', async () => {
  const { pageSheetsEngines } = await import('@gladoffice/platform/native-sheets-engines')
  const { connect } = await import('../src/lib/workspace/editor')
  const tab = workspace.createTab('sheets')
  const frame = document.createElement('iframe')
  document.body.append(frame)
  tab.frame = frame
  connect(tab)
  // the editor in the frame starts an engine after the handshake
  pageSheetsEngines(frame.contentWindow!).add('engine-1')
  // the frame goes with the tab, before its own dispose could run
  frame.remove()
  await workspace.closeTab(tab)
  expect(f.ended).toEqual([['engine-1']])
})
