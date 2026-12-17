// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A library item that could not go in opens as a new file (docs/spec/libraries.md, 3): a
// template too, and in the background while a library is open over the page.
import { beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  tabs: [] as { kind: string; shown: boolean; template?: string; lang?: string }[],
}))
// one open tab, `doc`
vi.mock('../src/lib/workspace/state.svelte', () => ({
  findTab: (id: string) => (id === 'doc' ? { id } : undefined),
}))
vi.mock('../src/lib/workspace/tabs', () => ({
  createTab: vi.fn((kind: string, _file: unknown, _saved: unknown, shown = true) => {
    const tab = { kind, shown, seeded: false, seedFromFile: () => void (tab.seeded = true) }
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
  history.replaceState(null, '', '#/doc')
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

it('a refused template decides its tab after its catalog loads: Settings opened meanwhile keeps it behind', async () => {
  // review r7 P2: the decision used to come before the load
  const id = templateLibrary.index[0]!.id
  libraryItemRefused({ library: 'templates', id, lang: 'en' })
  history.replaceState(null, '', '#/settings')
  await vi.waitFor(() => expect(state.tabs).toHaveLength(1))
  expect(state.tabs[0]!.shown).toBe(false)
})

it('a refusal that comes while the library’s Back is under way is decided where it lands', async () => {
  // review r6 P2: the library closed, its Back not landed yet: the address still reads #/image-lib
  history.replaceState(null, '', '#/image-lib')
  let land!: () => void
  vi.spyOn(history, 'back').mockImplementation(() => {
    land = () => {
      history.replaceState(null, '', '#/doc')
      dispatchEvent(new PopStateEvent('popstate'))
      dispatchEvent(new HashChangeEvent('hashchange'))
    }
  })
  const { historyBack } = await import('../src/lib/history-queue')
  const landed = historyBack()
  openLibraryItem(picture)
  expect(state.tabs).toEqual([])
  land()
  await landed
  await vi.waitFor(() => expect(state.tabs.at(-1)?.shown).toBe(true))
  vi.restoreAllMocks()
})

it('an item refused while a library is open opens in the background, the library left as it is', () => {
  // review r4 and r5 P2: a late refusal never changes the address under a library opened
  // since, the music library, a template preview or Settings included
  const shown = () => state.tabs.at(-1)!.shown
  for (const over of ['#/image-lib', '#/music-lib', '#/templates/t1', '#/settings']) {
    history.replaceState(null, '', over)
    openLibraryItem(picture)
    expect(shown()).toBe(false)
  }
  for (const under of ['#/doc', '#/home']) {
    history.replaceState(null, '', under)
    openLibraryItem(picture)
    expect(shown()).toBe(true)
  }
  // the library that chose it closing now: shown
  history.replaceState(null, '', '#/image-lib')
  openLibraryItem(picture, true)
  expect(shown()).toBe(true)
  expect(state.tabs.every((tab) => (tab as { seeded?: boolean }).seeded)).toBe(true)
})
