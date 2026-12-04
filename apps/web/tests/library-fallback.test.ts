// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A library item that could not go in opens as a new file (docs/spec/libraries.md, 3): a
// template too, and in the background while a library is open over the page.
import { beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  view: undefined as unknown,
  tabs: [] as { kind: string; shown: boolean; template?: string; lang?: string }[],
}))
vi.mock('../src/lib/libraries.svelte', () => ({
  libraries: {
    get view() {
      return state.view
    },
  },
}))
vi.mock('../src/lib/workspace/tabs', () => ({
  createTab: vi.fn((kind: string, _file: unknown, _saved: unknown, shown = true) => {
    const tab = { kind, shown }
    state.tabs.push(tab)
    return tab
  }),
  createTemplateTab: vi.fn((meta: { id: string }, shown = true, lang?: string) => {
    const tab = { kind: 'design', shown, template: meta.id, ...(lang ? { lang } : {}) }
    state.tabs.push(tab)
    return tab
  }),
}))
vi.mock('../src/lib/notices.svelte', () => ({ notify: vi.fn() }))
vi.mock('../src/i18n/runtime.svelte', () => ({ t: (key: string) => key }))

import { templateLibrary } from '@gladoffice/templates'
import { libraryItemRefused, openLibraryItem } from '../src/lib/library-fallback'

const picture = {
  library: 'pictures',
  file: {
    id: 'p',
    name: 'Lake.webp',
    bytes: new Uint8Array(4),
    mimeType: 'image/webp',
    lastModified: 1,
  },
} as const

beforeEach(() => {
  state.view = undefined
  state.tabs = []
})

it('a refused template opens as a new document made from it, in the chosen language', async () => {
  // review r4 P2: a template refused by a newly locked frame had no new file
  const id = templateLibrary.index[0]!.id
  libraryItemRefused({ library: 'templates', id, lang: 'fr' })
  await vi.waitFor(() =>
    expect(state.tabs).toEqual([{ kind: 'design', shown: true, template: id, lang: 'fr' }]),
  )
})

it('an item refused while a library is open opens in the background, the library left as it is', () => {
  // review r4 P2: a late refusal never changes the address under a library opened since
  state.view = { library: 'pictures' }
  openLibraryItem(picture)
  expect(state.tabs).toEqual([{ kind: 'image', shown: false, saveAsFirst: true }])
  state.view = undefined
  openLibraryItem(picture)
  expect(state.tabs.at(-1)).toEqual({ kind: 'image', shown: true, saveAsFirst: true })
})
