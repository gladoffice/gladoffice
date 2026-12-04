// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Choosing a library item (docs/spec/libraries.md, 3 and 5).
import { expect, it, vi } from 'vitest'
import type { LibraryInsertItem } from '@gladoffice/platform'

// the rule runs on the host each test gives it, not on the workspace
vi.mock('../src/lib/dialogs.svelte', () => ({ askLibraryUse: vi.fn() }))
vi.mock('../src/lib/libraries.svelte', () => ({ deliverInsert: vi.fn() }))
vi.mock('../src/lib/workspace/state.svelte', () => ({
  workspace: { tabs: [] },
  findTab: vi.fn(),
  moveTab: vi.fn(),
  activate: vi.fn(),
}))
vi.mock('../src/lib/workspace/tabs', () => ({ closeTab: vi.fn() }))

import {
  chooseLibraryItem,
  pictureInsert,
  type ChooseHost,
  type LibraryChoice,
} from '../src/lib/library-choose'
import type { LibraryUseAnswer } from '../src/lib/dialogs.svelte'
import type { Tab } from '../src/lib/workspace.svelte'
import { tileKind } from '../src/file-kind'
import { templateEditor } from '../src/template-counts'

interface FakeTab {
  id: string
  kind: string
  docKind?: string
  title: string
  untouched: boolean
}

function setup(tabs: FakeTab[], answer: LibraryUseAnswer = 'new') {
  const strip = [...tabs] as unknown as Tab[]
  const sent: [string, LibraryInsertItem][] = []
  const host: ChooseHost = {
    findTab: (id) => strip.find((tab) => tab.id === id),
    ask: vi.fn(async () => answer),
    insert: (tab, item) => void sent.push([tab.id, item]),
    async replace(old, next) {
      const index = strip.indexOf(old)
      strip.splice(strip.indexOf(next), 1)
      strip.splice(index, 1, next)
    },
    activate: vi.fn(),
  }
  const close = vi.fn()
  let made = 0
  const choice = (editor: string, kind = editor): LibraryChoice => ({
    editor,
    name: 'Red fox',
    load: async () => () => {
      const tab = {
        id: `new-${++made}`,
        kind,
        title: 'Red fox',
        untouched: false,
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
  const { host, close, choice, ids } = setup([blankImage])
  expect(await chooseLibraryItem(choice('image'), {}, close, host)).toBe('new')
  expect(ids()).toEqual(['img', 'new-1'])
  expect(close).toHaveBeenCalledWith()
  expect(host.ask).not.toHaveBeenCalled()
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
  expect(await chooseLibraryItem(choice('image'), { from: 'deck' }, close, host)).toBe('new')
  expect(ids()).toEqual(['deck', 'new-1'])
  expect(host.ask).not.toHaveBeenCalled()
  // a tab that is gone counts as Home
  expect(await chooseLibraryItem(choice('image'), { from: 'closed' }, close, host)).toBe('new')
})

it('an item from its own editor applies to an empty document in its tab', async () => {
  const other: FakeTab = { id: 'doc', kind: 'docs', title: 'Notes', untouched: false }
  const { host, close, choice, ids } = setup([blankImage, other])
  expect(await chooseLibraryItem(choice('image'), { from: 'img' }, close, host)).toBe('applied')
  // the item's tab takes the empty tab's place
  expect(ids()).toEqual(['new-1', 'doc'])
  expect(close).toHaveBeenCalledOnce()
  expect(host.ask).not.toHaveBeenCalled()
})

it('an item from its own editor asks before overwriting a document with content', async () => {
  const overwrite = setup([usedImage], 'overwrite')
  expect(
    await chooseLibraryItem(
      overwrite.choice('image'),
      { from: 'img' },
      overwrite.close,
      overwrite.host,
    ),
  ).toBe('applied')
  expect(overwrite.host.ask).toHaveBeenCalledWith('Red fox', 'Holiday.png')
  expect(overwrite.ids()).toEqual(['new-1'])
  const fresh = setup([usedImage], 'new')
  expect(
    await chooseLibraryItem(fresh.choice('image'), { from: 'img' }, fresh.close, fresh.host),
  ).toBe('new')
  expect(fresh.ids()).toEqual(['img', 'new-1'])
})

it('Cancel leaves the document and the library as they were', async () => {
  const { host, close, choice, ids } = setup([usedImage], 'cancel')
  const picture = choice('image')
  const load = vi.spyOn(picture, 'load')
  expect(await chooseLibraryItem(picture, { from: 'img' }, close, host)).toBe('cancelled')
  expect(ids()).toEqual(['img'])
  expect(close).not.toHaveBeenCalled()
  expect(load).not.toHaveBeenCalled()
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
  expect(await chooseLibraryItem(choice('movie', 'design'), { from: 'v' }, close, host)).toBe(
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
    await chooseLibraryItem(other.choice('design'), { from: 'c' }, other.close, other.host),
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
  // a presentation: to the deck's editor, which asks how to use it; never the shell's question
  expect(await chooseLibraryItem(template('slides'), { insert: 'deck' }, close, host)).toBe(
    'inserted',
  )
  expect(sent).toEqual([['deck', item]])
  expect(close).toHaveBeenCalledWith('deck')
  expect(host.activate).toHaveBeenCalledWith('deck')
  expect(host.ask).not.toHaveBeenCalled()
  // a website template is another editor's: a new document beside the deck
  expect(await chooseLibraryItem(template('web'), { insert: 'deck' }, close, host)).toBe('new')
  expect(sent).toHaveLength(1)
  expect(ids()).toEqual(['deck', 'new-1'])
  expect(host.ask).not.toHaveBeenCalled()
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
  // only when set
  expect(pictureInsert(file, {})).toEqual({ library: 'pictures', file })
  expect(pictureInsert(file, { pixelated: false })).toEqual({ library: 'pictures', file })
})
