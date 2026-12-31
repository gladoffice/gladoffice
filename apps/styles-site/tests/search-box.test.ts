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

async function search(words: string) {
  vi.stubGlobal('fetch', async (url: string) => ({
    ok: true,
    json: async () => (url === 'index' ? entries : {}),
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

it('a search without results is a sentence, not an empty list', async () => {
  const box = await search('zzz')
  await waitFor(() => expect(document.querySelector('.search-none')).not.toBeNull())
  expect(screen.queryByRole('listbox')).toBeNull()
  expect(box.hasAttribute('aria-controls')).toBe(false)
  expect(box.hasAttribute('aria-activedescendant')).toBe(false)
})
