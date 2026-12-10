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

it('a plain notice leaves after 7 s; one asked to stay waits to be dismissed', async () => {
  vi.useFakeTimers()
  try {
    vi.stubGlobal('$state', (value: unknown) => value)
    vi.resetModules()
    const { notices, notify, dismiss } = await import('../src/lib/notices.svelte')
    notify('Saved')
    notify('Opened “harbour” as a new video. Left out: Scripts', false, undefined, { stay: true })
    expect(notices).toHaveLength(2)
    vi.advanceTimersByTime(7000)
    expect(notices.map((n) => n.message)).toEqual([
      'Opened “harbour” as a new video. Left out: Scripts',
    ])
    dismiss(notices[0]!.id)
    expect(notices).toHaveLength(0)
  } finally {
    vi.useRealTimers()
  }
})

it('a notice with a key is not shown again while one with that key is', async () => {
  vi.stubGlobal('$state', (value: unknown) => value)
  vi.resetModules()
  const { notices, notify, noticeText, dismiss } = await import('../src/lib/notices.svelte')
  const reload = { label: 'Reload', run() {} }
  notify('Update ready', false, reload, { key: 'new-release' })
  notify('Saved')
  notify('Reload to continue', false, reload, { key: 'new-release' })
  expect(notices.map((n) => noticeText(n.message))).toEqual(['Update ready', 'Saved'])
  dismiss(notices[0]!.id)
  notify('Reload to continue', false, reload, { key: 'new-release' })
  expect(notices.map((n) => noticeText(n.message))).toEqual(['Saved', 'Reload to continue'])
})

it('a thrown undefined is an error notice; a notice without an error is not', async () => {
  vi.stubGlobal('$state', (value: unknown) => value)
  vi.resetModules()
  const { notices, notify } = await import('../src/lib/notices.svelte')
  notify('Saved')
  notify('Could not save', undefined)
  expect(notices.map((shown) => shown.error)).toEqual([false, true])
})
