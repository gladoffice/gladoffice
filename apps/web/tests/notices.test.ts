// SPDX-License-Identifier: Apache-2.0
// Notices that stay on screen follow a language switch (docs/spec/shell.md, Notices).
import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => vi.unstubAllGlobals())

it('a notice that stays follows a language switch; an editor note stays as written', async () => {
  vi.stubGlobal('$state', (value: unknown) => value)
  const { notices, notify, noticeText } = await import('../src/lib/notices.svelte')
  let lang = 'en'
  const t = (en: string, fr: string) => (lang === 'en' ? en : fr)
  notify(() => t('Could not save', 'Impossible d’enregistrer'), true, {
    label: () => t('Retry', 'Réessayer'),
    run() {},
  })
  notify('Comments are not kept in Markdown.', true)
  const [error, note] = notices
  expect(noticeText(error!.message)).toBe('Could not save')
  lang = 'fr'
  expect(noticeText(error!.message)).toBe('Impossible d’enregistrer')
  expect(noticeText(error!.actions[0]!.label)).toBe('Réessayer')
  expect(noticeText(note!.message)).toBe('Comments are not kept in Markdown.')
})
