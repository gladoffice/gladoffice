// SPDX-License-Identifier: Apache-2.0
// The editor panel's newer-file strip (docs/spec/shell.md, A file of a newer version): an SVG
// or 3D file of a newer version, opened read-only, says why its first Save asks where.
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
vi.mock('../../src/page-editors', async (original) => ({
  ...(await original<typeof import('../../src/page-editors')>()),
  pageEditors: {},
}))
vi.mock('../../src/lib/install.svelte', () => ({
  installEntry: () => true,
  appUpdatesEntry: () => false,
  openInstall: vi.fn(),
}))

const { Tab } = await import('../../src/lib/workspace.svelte')
const { default: EditorPanel } = await import('../../src/components/EditorPanel.svelte')

let component: ReturnType<typeof mount> | undefined
afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
})

async function panel(tab: InstanceType<typeof Tab>): Promise<HTMLElement> {
  const target = document.body.appendChild(document.createElement('div'))
  component = mount(EditorPanel, { target, props: { tab } })
  flushSync()
  // the strip loads on first use
  await vi.waitFor(() => expect(target.querySelector('[data-newer-file]')).not.toBeNull())
  return target
}

it('an SVG or 3D file of a newer minor shows the newer-file strip', async () => {
  for (const kind of ['svg', 'scene3d'] as const) {
    const tab = new Tab(`t-${kind}`, kind, 'Future', undefined, false)
    tab.mounted = true
    tab.importSummary = { compat: [], items: [], newer: { schema: 1, minor: 2 } }
    const target = await panel(tab)
    expect(target.querySelector('[data-newer-file]')!.textContent).toContain(en.importNewer)
    await unmount(component!)
    component = undefined
  }
})

it('a deck shows its import strip once the editor reports what it found', async () => {
  const tab = new Tab('t-deck', 'slides', 'Deck.pptx', undefined, false)
  tab.mounted = true
  const target = document.body.appendChild(document.createElement('div'))
  component = mount(EditorPanel, { target, props: { tab } })
  flushSync()
  expect(target.querySelector('[data-import-strip]')).toBeNull()
  tab.importSummary = {
    compat: [],
    items: [{ code: 'text.bullet', severity: 'approx', slide: 0, count: 1 }],
  }
  await vi.waitFor(() => expect(target.querySelector('[data-import-strip]')).not.toBeNull())
})

it('a file of a newer major opened read-only shows the same strip', async () => {
  const tab = new Tab('t-major', 'svg', 'Future', undefined, false)
  tab.mounted = true
  tab.newerFormat = { format: 'glad-svg', fileSchema: 2, appSchema: 1 }
  const target = await panel(tab)
  expect(target.querySelector('[data-newer-file] a')?.getAttribute('href')).toBe('#/install')
})
