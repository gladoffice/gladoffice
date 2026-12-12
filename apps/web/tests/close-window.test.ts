// SPDX-License-Identifier: Apache-2.0
// The desktop window's close never waits for good on a save (docs/spec/desktop-electron.md,
// A save that never ends).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

interface FakeTab {
  id: string
  title: string
  dirty: boolean
  saving: boolean
  saveOpen: boolean
  readonly saveRunning: boolean
}

const f = vi.hoisted(() => ({
  tabs: [] as FakeTab[],
  closeTab: vi.fn(async (_tab: FakeTab): Promise<unknown> => undefined),
  askConfirm: vi.fn(async (_text: { message: string; confirm: string }) => true),
  prepareReload: vi.fn(async () => {}),
}))
vi.mock('../src/lib/workspace/tabs', () => ({ closeTab: f.closeTab }))
vi.mock('../src/lib/workspace/state.svelte', () => ({
  workspace: {
    get tabs() {
      return f.tabs
    },
  },
  findTab: (id: string) => f.tabs.find((tab) => tab.id === id),
  prepareReload: f.prepareReload,
}))
vi.mock('../src/lib/dialogs.svelte', () => ({ askConfirm: f.askConfirm }))
vi.mock('../src/i18n/runtime.svelte', () => ({
  t: (key: string, params?: { name?: string }) => (params?.name ? `${key}: ${params.name}` : key),
}))

const { closeUnsavedTabs } = await import('../src/lib/workspace/close-window')

function tab(saving = false): FakeTab {
  const made: FakeTab = {
    id: 'report',
    title: 'Report.docx',
    dirty: true,
    saving,
    saveOpen: false,
    get saveRunning() {
      return this.saving || this.saveOpen
    },
  }
  f.tabs = [made]
  return made
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
})

it('a save that never ends asks before the window closes: Close anyway closes, Cancel keeps it', async () => {
  // the tab's own save, running when the close came, never ends: Close anyway
  tab(true)
  let closed: boolean | undefined
  void closeUnsavedTabs().then((close) => (closed = close))
  await vi.advanceTimersByTimeAsync(9_900)
  expect(f.askConfirm).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(200)
  expect(f.askConfirm).toHaveBeenCalledWith({
    message: 'closeWindowSaveStuck: Report.docx',
    confirm: 'linkedCloseAnyway',
  })
  await vi.advanceTimersByTimeAsync(0)
  expect(closed).toBe(true)
  expect(f.closeTab).not.toHaveBeenCalled()
  expect(f.prepareReload).toHaveBeenCalled()

  // the Save chosen in the question never ends: Cancel keeps the window
  vi.clearAllMocks()
  const stuck = tab()
  f.closeTab.mockImplementationOnce(async () => {
    stuck.saving = true
    return new Promise(() => {})
  })
  f.askConfirm.mockResolvedValueOnce(false)
  closed = undefined
  void closeUnsavedTabs().then((close) => (closed = close))
  await vi.advanceTimersByTimeAsync(10_100)
  expect(f.askConfirm).toHaveBeenCalledOnce()
  expect(closed).toBe(false)
  expect(f.prepareReload).not.toHaveBeenCalled()
})

it('a Save As dialog the user has open waits without a limit', async () => {
  const open = tab()
  open.saveOpen = true
  let closed: boolean | undefined
  void closeUnsavedTabs().then((close) => (closed = close))
  await vi.advanceTimersByTimeAsync(60_000)
  expect(f.askConfirm).not.toHaveBeenCalled()
  open.saveOpen = false
  open.dirty = false
  await vi.advanceTimersByTimeAsync(100)
  expect(closed).toBe(true)
  expect(f.askConfirm).not.toHaveBeenCalled()
})
