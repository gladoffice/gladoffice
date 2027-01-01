// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The top bar's search as a screen reader and the keyboard meet it (docs/spec/styles-site.md,
// Search; docs/spec/accessibility.md, The sites).
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte'
import { afterEach, expect, it, vi } from 'vitest'
import Search from '../src/components/Search.svelte'
import en from '../src/i18n/en'

const entries = [
  ['bauhaus', 'Bauhaus', 'bauhaus', ''],
  ['baroque', 'Baroque', 'baroque', ''],
]

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function search(words: string, index: Promise<unknown> = Promise.resolve(entries)) {
  vi.stubGlobal('fetch', async (url: string) => ({
    ok: true,
    json: () => (url === 'index' ? index : Promise.resolve({})),
  }))
  render(Search, {
    lang: 'en',
    home: '/styles/',
    index: 'index',
    synonyms: 'synonyms',
    strings: {
      label: en.searchLabel,
      placeholder: en.searchPlaceholder,
      none: en.searchNoResults,
      one: en.searchResults_one,
      other: en.searchResults_other,
    },
  })
  const box = screen.getByRole('combobox')
  await fireEvent.focus(box)
  await fireEvent.input(box, { target: { value: words } })
  return box
}

it('the search says which result the arrow keys are on, and Tab leaves it for the page', async () => {
  const box = await search('ba')
  await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(2))
  const options = screen.getAllByRole('option')
  const active = () => document.getElementById(box.getAttribute('aria-activedescendant')!)
  expect(document.getElementById(box.getAttribute('aria-controls')!)?.role).toBe('listbox')
  expect(active()).toBe(options[0])
  await fireEvent.keyDown(box, { key: 'ArrowDown' })
  expect(active()).toBe(options[1])
  expect(options.map((o) => o.getAttribute('aria-selected'))).toEqual(['false', 'true'])
  // the list closes when the focus leaves the field, so Tab must not go into it
  for (const option of options) {
    expect(option.tabIndex).toBe(-1)
    expect(option.querySelector('a, button')).toBeNull()
  }
})

it('while the index is on its way the search says nothing, and the arrow keys wait for it', async () => {
  let arrive = (_: unknown) => {}
  const box = await search('ba', new Promise((resolve) => (arrive = resolve)))
  await fireEvent.keyDown(box, { key: 'ArrowDown' })
  expect(document.querySelector('.search-none')).toBeNull()
  expect(document.querySelector('[aria-live]')!.textContent).toBe('')
  arrive(entries)
  const options = await screen.findAllByRole('option')
  expect(box.getAttribute('aria-activedescendant')).toBe(options[0]!.id)
})

it('the arrow keys keep the chosen result in view', async () => {
  const seen: string[] = []
  Element.prototype.scrollIntoView = function () {
    seen.push(this.id)
  }
  const box = await search('ba')
  const options = await screen.findAllByRole('option')
  await fireEvent.keyDown(box, { key: 'ArrowDown' })
  await waitFor(() => expect(seen.at(-1)).toBe(options[1]!.id))
})

it('a search without results is a sentence, not an empty list', async () => {
  const box = await search('zzz')
  await waitFor(() => expect(document.querySelector('.search-none')).not.toBeNull())
  // a screen reader hears what the page shows
  expect(document.querySelector('[aria-live]')!.textContent).toBe(
    document.querySelector('.search-none')!.textContent,
  )
  expect(screen.queryByRole('listbox')).toBeNull()
  expect(box.hasAttribute('aria-controls')).toBe(false)
  expect(box.hasAttribute('aria-activedescendant')).toBe(false)
})
