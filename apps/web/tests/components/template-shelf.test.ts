// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { within } from '@testing-library/dom'
import { flushSync, mount, unmount } from 'svelte'

const dictionaries = vi.hoisted(() => {
  const delayed = () => {
    let release!: () => void
    const ready = new Promise<void>((resolve) => (release = resolve))
    return { ready, release, requested: false }
  }
  return { fr: delayed(), de: delayed() }
})
// Delay the real dictionaries, keeping the strip and its language switch intact.
vi.mock('../../../../packages/artboard/src/i18n/locales/fr', async (original) => {
  dictionaries.fr.requested = true
  await dictionaries.fr.ready
  return original()
})
vi.mock('../../../../packages/artboard/src/i18n/locales/de', async (original) => {
  dictionaries.de.requested = true
  await dictionaries.de.ready
  return original()
})
vi.mock('../../src/lib/workspace.svelte', () => ({ activate: vi.fn(), createTab: vi.fn() }))
vi.mock('../../src/lib/theme.svelte', () => ({ theme: { effective: 'light' } }))
vi.mock('../../src/style-service', () => ({ stylePickerService: async () => undefined }))

const { default: TemplateShelf } = await import('../../src/components/TemplateShelf.svelte')
const { setLanguage } = await import('../../src/i18n/runtime.svelte')
const { setLang, textIn } = await import('../../../../packages/artboard/src/i18n')

let component: ReturnType<typeof mount> | undefined
afterEach(async () => {
  dictionaries.fr.release()
  dictionaries.de.release()
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  await setLanguage('en')
  await setLang('en')
})

it('the Home template strip waits for its interface language before showing labels', async () => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  await setLanguage('fr')
  const target = document.createElement('div')
  document.body.append(target)
  component = mount(TemplateShelf, { target })
  flushSync()
  const placeholder = () => {
    expect(target.querySelector('.templates-placeholder')?.textContent).toBe('')
    expect(target.querySelector('[data-strip-row]')).toBeNull()
    expect(target.textContent?.trim()).toBe('')
  }
  placeholder()
  await vi.waitFor(() => expect(dictionaries.fr.requested).toBe(true))
  placeholder()

  dictionaries.fr.release()
  const french = await textIn('fr', 'Presentation')
  await vi.waitFor(() => expect(within(target).getByRole('button', { name: french })).toBeTruthy())
  expect(target.querySelector('.templates-placeholder')).toBeNull()
  expect(within(target).queryByRole('button', { name: 'Presentation' })).toBeNull()
  expect(target.querySelector('[data-strip-row]')?.children.length).toBeGreaterThan(0)

  await setLanguage('de')
  flushSync()
  await vi.waitFor(() => expect(dictionaries.de.requested).toBe(true))
  placeholder()
  dictionaries.de.release()
  const german = await textIn('de', 'Presentation')
  await vi.waitFor(() => expect(within(target).getByRole('button', { name: german })).toBeTruthy())
  expect(within(target).queryByRole('button', { name: french })).toBeNull()
  expect(within(target).queryByRole('button', { name: 'Presentation' })).toBeNull()

  await setLanguage('en')
  await vi.waitFor(() =>
    expect(within(target).getByRole('button', { name: 'Presentation' })).toBeTruthy(),
  )
})
