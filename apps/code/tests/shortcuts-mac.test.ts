// SPDX-License-Identifier: Apache-2.0
// Shortcut display (docs/spec/quality.md): on a Mac Code & Text shows ⌘ in its tooltips.
import { afterEach, expect, it, vi } from 'vitest'
import type { EditorContext } from '@gladoffice/platform'

vi.mock('@gladoffice/i18n', async (actual) => {
  const i18n = await actual<typeof import('@gladoffice/i18n')>()
  return {
    ...i18n,
    IS_MAC: true,
    platformShortcuts: (text: string, lang?: import('@gladoffice/i18n').Lang, mac = true) =>
      i18n.platformShortcuts(text, lang, mac),
  }
})

const { mountEditor } = await import('../src/index')

afterEach(() => document.body.replaceChildren())

it('Code & Text shows Mac keys on a Mac', async () => {
  const host = document.body.appendChild(document.createElement('div'))
  const context = {
    lang: 'en',
    platform: { files: { save: vi.fn() }, dialogs: { alert: vi.fn() } },
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
  } as unknown as EditorContext
  await mountEditor(host, context)
  expect(host.querySelector<HTMLElement>('[data-command="toolbar.find"]')!.title).toBe('Find (⌘F)')
})
