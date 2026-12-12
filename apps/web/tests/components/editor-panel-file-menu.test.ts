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
// no editor mounts in this test: the panel shows what the tab says
vi.mock('../../src/page-editors', () => ({ pageEditors: {} }))
vi.mock('../../src/lib/install.svelte', () => ({
  installEntry: () => true,
  appUpdatesEntry: () => false,
  openInstall: vi.fn(),
}))

const { Tab } = await import('../../src/lib/workspace.svelte')
const { default: EditorPanel } = await import('../../src/components/EditorPanel.svelte')

const components: ReturnType<typeof mount>[] = []
afterEach(async () => {
  for (const component of components.splice(0)) await unmount(component)
  document.body.replaceChildren()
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
