// SPDX-License-Identifier: Apache-2.0
// The editor choice strip follows the tab's file: a Save As that gives a new text
// document a Markdown name offers the other editor at once (docs/spec/editors.md).
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import type { OfficeFile } from '@gladoffice/platform'

vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  platform: {},
}))
vi.mock('../../src/lib/theme.svelte', () => ({ theme: { choice: 'light', effective: 'light' } }))
vi.mock('../../src/lib/notices.svelte', () => ({ notify: vi.fn() }))
vi.mock('../../src/lib/dialogs.svelte', () => ({}))
vi.mock('../../src/lib/ui.svelte', () => ({ ui: {} }))
vi.mock('../../src/i18n/runtime.svelte', () => ({
  t: (key: string) => key,
  currentLang: () => 'en',
}))
vi.mock('../../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))

const { Tab } = await import('../../src/lib/workspace.svelte')
const { default: EditorChoiceStrip } = await import('../../src/components/EditorChoiceStrip.svelte')

let component: ReturnType<typeof mount> | undefined
afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
})

const file = (name: string): OfficeFile => ({
  id: 'notes',
  name,
  bytes: new TextEncoder().encode('# Notes'),
  mimeType: 'text/plain',
  lastModified: 1,
})

it('the editor choice strip appears once Save As gives the file a Markdown name', () => {
  const tab = new Tab('t1', 'code', 'Untitled', file('Untitled.txt'), false)
  const target = document.createElement('div')
  document.body.append(target)
  component = mount(EditorChoiceStrip, { target, props: { tab } })
  flushSync()
  expect(target.querySelector('[data-editor-strip]')).toBeNull()
  tab.file = file('Notes.md')
  flushSync()
  expect(target.querySelector('[data-editor-strip="markdown"]')).not.toBeNull()
})
