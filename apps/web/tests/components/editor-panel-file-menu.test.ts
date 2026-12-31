// SPDX-License-Identifier: Apache-2.0
// Each editor frame hears its own tab's File menu offer (docs/spec/shell.md, New and Open
// with): a change to one tab sends its frame a new offer and leaves the other frames alone.
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { en } from '../../src/i18n/en'

vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  platform: {},
}))
vi.mock('../../src/lib/theme.svelte', () => ({ theme: { choice: 'light', effective: 'light' } }))
vi.mock('../../src/lib/notices.svelte', () => ({ notify: vi.fn() }))
vi.mock('../../src/lib/dialogs.svelte', () => ({}))
vi.mock('../../src/lib/ui.svelte', () => ({ ui: {} }))
vi.mock('../../src/i18n/runtime.svelte', () => ({
  t: (key: keyof typeof en) => en[key] ?? key,
  currentLang: () => 'en',
}))
vi.mock('../../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))
// no editor mounts unless a test lends the panel one: the panel shows what the tab says
const editors = vi.hoisted(() => ({}) as Record<string, unknown>)
vi.mock('../../src/page-editors', async (original) => ({
  ...(await original<typeof import('../../src/page-editors')>()),
  pageEditors: editors,
}))
vi.mock('../../src/lib/install.svelte', () => ({
  installEntry: () => true,
  appUpdatesEntry: () => false,
  openInstall: vi.fn(),
}))

const { Tab } = await import('../../src/lib/workspace.svelte')
const { markMotionLevel } = await import('@gladoffice/platform/motion-level')
const { default: EditorPanel } = await import('../../src/components/EditorPanel.svelte')

const components: ReturnType<typeof mount>[] = []
afterEach(async () => {
  for (const component of components.splice(0)) await unmount(component)
  document.body.replaceChildren()
  for (const kind of Object.keys(editors)) delete editors[kind]
})

function panel(tab: InstanceType<typeof Tab>) {
  const send = vi.spyOn(tab, 'send')
  const target = document.body.appendChild(document.createElement('div'))
  components.push(mount(EditorPanel, { target, props: { tab } }))
  flushSync()
  return () => send.mock.calls.filter(([message]) => message.type === 'file-menu')
}

it('a tab that joins a git folder offers Save with note to its own frame only', () => {
  const one = new Tab('t-one', 'docs', 'One', undefined, false)
  const two = new Tab('t-two', 'docs', 'Two', undefined, false)
  one.mounted = two.mounted = true
  const oneOffers = panel(one)
  const twoOffers = panel(two)
  expect(oneOffers()).toHaveLength(1)
  expect(twoOffers()).toHaveLength(1)
  one.inGitFolder = true
  flushSync()
  expect(oneOffers()).toHaveLength(2)
  expect(oneOffers()[1]![0]).toMatchObject({ saveWithNote: en.saveWithNoteMenu })
  expect(twoOffers()).toHaveLength(1)
})

it('a frame hears its offer once its editor has mounted', () => {
  const tab = new Tab('t-late', 'docs', 'Late', undefined, false)
  const offers = panel(tab)
  expect(offers()).toHaveLength(0)
  tab.mounted = true
  flushSync()
  expect(offers()).toHaveLength(1)
})

it('an editor mounted by the real handler hears one offer, and one more only when its tab changes', async () => {
  editors.docs = async () => ({
    mountEditor: async () => ({ save: vi.fn(), dispose: vi.fn() }),
  })
  const one = new Tab('t-real-one', 'docs', 'One', undefined, false)
  const two = new Tab('t-real-two', 'docs', 'Two', undefined, false)
  const oneOffers = panel(one)
  const twoOffers = panel(two)
  await vi.waitFor(() => expect(one.mounted && two.mounted).toBe(true))
  flushSync()
  expect(oneOffers()).toHaveLength(1)
  expect(twoOffers()).toHaveLength(1)
  one.inGitFolder = true
  flushSync()
  expect(oneOffers()).toHaveLength(2)
  expect(twoOffers()).toHaveLength(1)
})

it("an editor's frame carries the page's motion level and follows its changes", () => {
  markMotionLevel('off')
  const tab = new Tab('t-motion', 'docs', 'Motion', undefined, false)
  panel(tab)
  // jsdom loads no page into the frame
  const page = document.implementation.createHTMLDocument()
  Object.defineProperty(tab.frame!, 'contentDocument', { value: page })
  tab.frame!.dispatchEvent(new Event('load'))
  expect(page.documentElement.dataset.motion).toBe('off')
  markMotionLevel('full')
  expect(page.documentElement.dataset.motion).toBe('full')
  markMotionLevel(null)
})
