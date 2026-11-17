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

it('Dismiss closes the editor choice strip for this tab', () => {
  const tab = new Tab('t2', 'code', 'Notes.md', file('Notes.md'), false)
  const target = document.body.appendChild(document.createElement('div'))
  component = mount(EditorChoiceStrip, { target, props: { tab } })
  flushSync()
  const strip = target.querySelector('[data-editor-strip="markdown"]')!
  strip.querySelector<HTMLButtonElement>('button[aria-label="dismiss"]')!.click()
  flushSync()
  expect(target.querySelector('[data-editor-strip]')).toBeNull()
})

it('the import strip shows its details, hides them, and Dismiss closes it', async () => {
  const { default: ImportStrip } = await import('../../src/components/ImportStrip.svelte')
  const tab = new Tab('t3', 'slides', 'Deck.pptx', undefined, false)
  tab.importSummary = {
    compat: [],
    items: [{ code: 'text.bullet', severity: 'approx', slide: 0, count: 1 }],
  }
  const target = document.body.appendChild(document.createElement('div'))
  component = mount(ImportStrip, { target, props: { tab } })
  flushSync()
  const strip = () => target.querySelector('[data-import-strip]')
  const details = () =>
    [...strip()!.querySelectorAll('button')].find((b) => b.hasAttribute('aria-expanded'))!
  expect(strip()!.querySelector('.import-strip-details')).toBeNull()
  details().click()
  flushSync()
  expect(strip()!.querySelector('.import-strip-details')?.textContent).toContain('importText')
  details().click()
  flushSync()
  expect(strip()!.querySelector('.import-strip-details')).toBeNull()
  strip()!.querySelector<HTMLButtonElement>('button[aria-label="dismiss"]')!.click()
  flushSync()
  expect(strip()).toBeNull()
})
