// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Choosing a library item (docs/spec/libraries.md, 3 and 5): it never asks.
import { expect, it, vi } from 'vitest'
import type { LibraryInsertItem } from '@gladoffice/platform'

// the rule runs on the host each test gives it, not on the workspace
vi.mock('../src/lib/workspace/state.svelte', () => ({
  findTab: vi.fn(),
  activate: vi.fn(),
}))
vi.mock('../src/lib/workspace/tabs', () => ({ replaceTab: vi.fn() }))
vi.mock('../src/lib/notices.svelte', () => ({ notify: vi.fn() }))
vi.mock('../src/i18n/runtime.svelte', () => ({ t: (key: string) => key }))

import {
  chooseLibraryItem,
  pictureInsert,
  type ChooseHost,
  type LibraryChoice,
} from '../src/lib/library-choose'
import type { Tab } from '../src/lib/workspace.svelte'
import { tileKind } from '../src/file-kind'
import { templateEditor } from '../src/template-counts'

interface FakeTab {
  id: string
  kind: string
  docKind?: string
  title: string
  untouched: boolean
  /** read-only (another window edits its file) or not mounted: takes no item */
  locked?: boolean
}

function setup(tabs: FakeTab[]) {
  const strip = [...tabs] as unknown as Tab[]
  const sent: [string, LibraryInsertItem][] = []
  const host: ChooseHost = {
    findTab: (id) => strip.find((tab) => tab.id === id),
    receives: (tab) => !(tab as unknown as { locked?: boolean }).locked,
    insert: (tab, item) => void sent.push([tab.id, item]),
    // as replaceTab: only a tab that is still blank gives way
    async replace(old, next) {
      if (!old.untouched) return false
      const index = strip.indexOf(old)
      strip.splice(strip.indexOf(next), 1)
      strip.splice(index, 1, next)
      return true
    },
    activate: vi.fn(),
    show: vi.fn(),
    takeEntry: vi.fn(),
    refused: vi.fn(),
    // the loaded item as a new file: a tab of its own, never fetched again
    openItem: vi.fn((item: LibraryInsertItem) => {
      strip.push({ id: `apart-${item.library}`, kind: 'audio' } as unknown as Tab)
      return true
    }),
  }
  const close = vi.fn()
  let made = 0
  const choice = (editor: string, kind = editor): LibraryChoice => ({
    editor,
    name: 'Red fox',
    load:
      async () =>
      (show = true) => {
        const tab = {
          id: `new-${++made}`,
          kind,
          title: 'Red fox',
          untouched: false,
          shown: show,
        } as unknown as Tab
        strip.push(tab)
        return tab
      },
    insert: async () => ({ library: 'sounds', sound: 'pop', name: 'Pop' }),
  })
  const ids = () => strip.map((tab) => tab.id)
  return { host, close, choice, ids, sent }
}

const blankImage: FakeTab = { id: 'img', kind: 'image', title: 'Untitled image', untouched: true }
const usedImage: FakeTab = { id: 'img', kind: 'image', title: 'Holiday.png', untouched: false }

it('an item from Home opens as a new document', async () => {
  const { close, choice, ids, host } = setup([blankImage])
  expect(await chooseLibraryItem(choice('image'), {}, close, host)).toBe('new')
  expect(ids()).toEqual(['img', 'new-1'])
  expect(close).toHaveBeenCalledWith()
})

it('an item from another editor opens as a new document', async () => {
  const slides: FakeTab = {
    id: 'deck',
    kind: 'design',
    docKind: 'deck',
    title: 'Deck',
    untouched: true,
  }
  const { host, close, choice, ids } = setup([slides])
  expect(await chooseLibraryItem(choice('image'), { new: 'deck' }, close, host)).toBe('new')
  expect(ids()).toEqual(['deck', 'new-1'])
  // a tab that is gone counts as Home
  expect(await chooseLibraryItem(choice('image'), { new: 'closed' }, close, host)).toBe('new')
})

it('an item from its own editor applies to an empty document in its tab', async () => {
  const other: FakeTab = { id: 'doc', kind: 'docs', title: 'Notes', untouched: false }
  const { host, close, choice, ids } = setup([blankImage, other])
  expect(await chooseLibraryItem(choice('image'), { new: 'img' }, close, host)).toBe('applied')
  // the item's tab takes the empty tab's place
  expect(ids()).toEqual(['new-1', 'doc'])
  expect(close).toHaveBeenCalledOnce()
})

it("an item that replaces an empty tab takes that tab's history entry", async () => {
  // as Open image does (libraries.md, 3): Back never shows the closed tab's address
  const { host, close, choice, ids } = setup([{ ...blankImage }])
  expect(await chooseLibraryItem(choice('image'), { new: 'img' }, close, host)).toBe('applied')
  // the library closes back onto the empty tab's entry, the item's tab is made unshown and
  // takes that entry over, without one of its own
  expect(close).toHaveBeenCalledWith('img')
  expect(host.findTab('new-1')).toMatchObject({ shown: false })
  // the empty tab is in front again as soon as the library has closed onto its entry, not a
  // task later at the Back's hashchange: the template gallery shows over Home, and a Home in
  // front made the new tab push an entry of its own over the closed tab's (build-25 E2E)
  expect(host.activate).toHaveBeenCalledWith('img')
  expect(vi.mocked(host.activate).mock.invocationCallOrder[0]).toBeLessThan(
    vi.mocked(host.takeEntry).mock.invocationCallOrder[0]!,
  )
  expect(host.takeEntry).toHaveBeenCalledWith('new-1', 'img')
  expect(host.show).not.toHaveBeenCalled()
  expect(ids()).toEqual(['new-1'])
  // edited at the last moment: the item opens beside it, in an entry of its own
  const late = setup([{ ...blankImage }])
  const picture = late.choice('image')
  const load = picture.load
  picture.load = async () => {
    const make = await load()
    return (show) => {
      ;(late.host.findTab('img') as unknown as FakeTab).untouched = false
      return make(show)
    }
  }
  expect(await chooseLibraryItem(picture, { new: 'img' }, late.close, late.host)).toBe('new')
  expect(late.host.show).toHaveBeenCalledWith('new-1')
  expect(late.host.takeEntry).not.toHaveBeenCalled()
  expect(late.ids()).toEqual(['img', 'new-1'])
})

it('an item opens beside a document with content without asking', async () => {
  const { host, close, choice, ids } = setup([usedImage])
  expect(await chooseLibraryItem(choice('image'), { new: 'img' }, close, host)).toBe('new')
  // the document is left as it is; nothing to answer
  expect(ids()).toEqual(['img', 'new-1'])
  expect(close).toHaveBeenCalledOnce()
})

it('an empty tab edited while the item loaded is kept, the item opens beside it', async () => {
  const tab = { ...blankImage }
  const { host, close, choice, ids } = setup([tab])
  const picture = choice('image')
  const load = picture.load
  // the user draws while the picture downloads
  picture.load = async () => {
    const make = await load()
    ;(host.findTab('img') as unknown as FakeTab).untouched = false
    return make
  }
  expect(await chooseLibraryItem(picture, { new: 'img' }, close, host)).toBe('new')
  expect(ids()).toEqual(['img', 'new-1'])
})

it('a choice whose ticket was voided while it loaded does nothing at all', async () => {
  // review r3 (one choice ticket): Escape while it loaded, the library perhaps opened again:
  // no tab made or shown, the library not closed, the empty tab untouched
  const { host, close, choice, ids, sent } = setup([{ ...blankImage }])
  expect(await chooseLibraryItem(choice('image'), { new: 'img' }, close, host, () => false)).toBe(
    'void',
  )
  expect(close).not.toHaveBeenCalled()
  expect(ids()).toEqual(['img'])
  // insert mode too: nothing handed over (an SVG picker opened again keeps its own request)
  const poster: FakeTab = { id: 'poster', kind: 'design', title: 'Poster', untouched: false }
  const other = setup([poster])
  expect(
    await chooseLibraryItem(
      other.choice('audio'),
      { insert: 'poster' },
      other.close,
      other.host,
      () => false,
    ),
  ).toBe('void')
  expect(other.sent).toEqual([])
  expect(other.close).not.toHaveBeenCalled()
  expect(sent).toEqual([])
})

it('a target locked while the item loaded gets nothing; the loaded item opens apart, with a notice', async () => {
  // review r2 P1-3 and r3: never fetched a second time
  const poster: FakeTab = { id: 'poster', kind: 'design', title: 'Poster', untouched: false }
  const { host, close, choice, ids, sent } = setup([poster])
  const sound = choice('audio')
  const load = vi.spyOn(sound, 'load')
  sound.insert = async () => {
    poster.locked = true
    return { library: 'sounds', sound: 'pop', name: 'Pop' }
  }
  expect(await chooseLibraryItem(sound, { insert: 'poster' }, close, host)).toBe('new')
  expect(sent).toEqual([])
  expect(host.refused).toHaveBeenCalledOnce()
  expect(host.openItem).toHaveBeenCalledWith({ library: 'sounds', sound: 'pop', name: 'Pop' })
  expect(load).not.toHaveBeenCalled()
  expect(ids()).toEqual(['poster', 'apart-sounds'])
  // review r4: the library closes first, so its entry never survives under the new tab
  expect(close.mock.invocationCallOrder[0]).toBeLessThan(
    vi.mocked(host.openItem).mock.invocationCallOrder[0]!,
  )
})

it('a library opened again while the blank tab was replaced keeps its address', async () => {
  // review r4 P2: the ticket is checked after the replacement too
  const blank: FakeTab = { id: 'blank', kind: 'audio', title: 'Untitled', untouched: true }
  const { host, close, choice } = setup([blank])
  let valid = true
  const replace = host.replace
  host.replace = async (old, next) => {
    const done = await replace(old, next)
    valid = false
    return done
  }
  expect(await chooseLibraryItem(choice('audio'), { new: 'blank' }, close, host, () => valid)).toBe(
    'void',
  )
  expect(host.takeEntry).not.toHaveBeenCalled()
  expect(host.show).not.toHaveBeenCalled()
})

it('a target that cannot take items gets nothing; the item opens as a new document, said so', async () => {
  // review r3: locked after the library opened, before the card was clicked
  const locked: FakeTab = {
    id: 'poster',
    kind: 'design',
    title: 'Poster',
    untouched: false,
    locked: true,
  }
  const { host, close, choice, ids, sent } = setup([locked])
  expect(await chooseLibraryItem(choice('audio'), { insert: 'poster' }, close, host)).toBe('new')
  expect(sent).toEqual([])
  expect(host.refused).toHaveBeenCalledOnce()
  expect(ids()).toEqual(['poster', 'new-1'])
})

it('insert mode sends the item to its tab and closes the library', async () => {
  const design: FakeTab = { id: 'poster', kind: 'design', title: 'Poster', untouched: false }
  const { host, close, choice, ids, sent } = setup([design])
  expect(await chooseLibraryItem(choice('audio'), { insert: 'poster' }, close, host)).toBe(
    'inserted',
  )
  expect(sent).toEqual([['poster', { library: 'sounds', sound: 'pop', name: 'Pop' }]])
  expect(close).toHaveBeenCalledWith('poster')
  expect(host.activate).toHaveBeenCalledWith('poster')
  expect(ids()).toEqual(['poster'])
})

it("a template's editor is the editor it opens in", async () => {
  expect(templateEditor('presentation')).toBe('slides')
  expect(templateEditor('website')).toBe('web')
  expect(templateEditor('mobile-app')).toBe('web')
  expect(templateEditor('video')).toBe('movie')
  expect(templateEditor('poster')).toBe('design')
  // a Video template's editor is a Design tab whose kind is video
  expect(tileKind('design', 'video')).toBe(templateEditor('social-story'))
  const video: FakeTab = {
    id: 'v',
    kind: 'design',
    docKind: 'video',
    title: 'Clip',
    untouched: true,
  }
  const { host, close, choice, ids } = setup([video])
  expect(await chooseLibraryItem(choice('movie', 'design'), { new: 'v' }, close, host)).toBe(
    'applied',
  )
  expect(ids()).toEqual(['new-1'])
  // a Design template is another editor's for a video tab
  const clip: FakeTab = {
    id: 'c',
    kind: 'design',
    docKind: 'video',
    title: 'Clip',
    untouched: true,
  }
  const other = setup([clip])
  expect(
    await chooseLibraryItem(other.choice('design'), { new: 'c' }, other.close, other.host),
  ).toBe('new')
  expect(other.ids()).toEqual(['c', 'new-1'])
})

it("the Templates panel's library sends a template to its own editor only", async () => {
  const deck: FakeTab = {
    id: 'deck',
    kind: 'design',
    docKind: 'deck',
    title: 'Deck',
    untouched: false,
  }
  const { host, close, choice, ids, sent } = setup([deck])
  const item: LibraryInsertItem = { library: 'templates', id: 'garden-voices', lang: 'fr' }
  const template = (editor: string): LibraryChoice => ({
    ...choice(editor, 'design'),
    insert: async () => item,
    ownEditorOnly: true,
  })
  // a presentation: to the deck's editor, which asks how to use it
  expect(await chooseLibraryItem(template('slides'), { insert: 'deck' }, close, host)).toBe(
    'inserted',
  )
  expect(sent).toEqual([['deck', item]])
  expect(close).toHaveBeenCalledWith('deck')
  expect(host.activate).toHaveBeenCalledWith('deck')
  // a website template is another editor's: a new document beside the deck
  expect(await chooseLibraryItem(template('web'), { insert: 'deck' }, close, host)).toBe('new')
  expect(sent).toHaveLength(1)
  expect(ids()).toEqual(['deck', 'new-1'])
})

it('a pixelated pick goes into the insert payload', () => {
  const file = {
    id: 'f',
    name: 'knight.png',
    bytes: new Uint8Array(),
    mimeType: 'image/png',
    lastModified: 0,
  }
  expect(pictureInsert(file, { pixelated: true })).toEqual({
    library: 'pictures',
    file,
    pixelated: true,
  })
  expect(pictureInsert(file, { pixelated: true }, 'background')).toEqual({
    library: 'pictures',
    file,
    into: 'background',
    pixelated: true,
  })
  // only when set; the title becomes the layer name
  expect(pictureInsert(file, {})).toEqual({ library: 'pictures', file })
  expect(pictureInsert(file, { pixelated: false })).toEqual({ library: 'pictures', file })
  expect(pictureInsert(file, { title: 'Knight' })).toEqual({
    library: 'pictures',
    file,
    name: 'Knight',
  })
})
