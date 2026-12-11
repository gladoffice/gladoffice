// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The music library over the shell (docs/spec/music-library.md, Shell).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const created = vi.hoisted(() => ({
  tabs: [] as { id: string; seeded?: boolean }[],
  /** a score the copy took the place of */
  replaced: vi.fn(async () => true),
}))
vi.mock('../../src/lib/workspace/tabs', () => ({
  createTab: vi.fn((kind: string, file: { name: string; bytes: Uint8Array }) => {
    const tab = {
      id: `tab-${created.tabs.length}`,
      kind,
      file,
      seeded: false,
      seedFromFile: () => void (tab.seeded = true),
    }
    created.tabs.push(tab)
    return tab
  }),
  replaceTab: created.replaced,
}))
vi.mock('../../src/lib/workspace/state.svelte', () => ({
  activate: vi.fn((id: string) => history.pushState(null, '', `#/${id}`)),
  // an empty score the library was opened from
  findTab: (id: string) =>
    id === 'doc-1' ? { id, kind: 'music', untouched: true, mounted: true } : undefined,
  workspace: { active: 'doc-1', tabs: [] },
}))
const exported = vi.hoisted(() => vi.fn(async (_file: unknown) => true))
vi.mock('../../src/lib/workspace/save', () => ({ exportFromEditor: exported }))
vi.mock('../../src/lib/workspace.svelte', () => ({
  findTab: (id: string) => (id === 'doc-1' ? { id } : undefined),
}))

import {
  downloadLibraryFile,
  followMusicLibraryRoute,
  musicLibrary,
  musicLibraryClosed,
  musicLibraryLeft,
  musicLibraryViewChanged,
  openLibraryPiece,
  openMusicLibrary,
} from '../../src/lib/music-library.svelte'

beforeEach(() => {
  history.replaceState(null, '', '#/doc-1')
  musicLibrary.open = false
  musicLibrary.params = ''
  created.tabs = []
})
afterEach(() => vi.restoreAllMocks())

/** a Back that lands (its popstate), as the shell's history queue waits for one */
const landed = () => void dispatchEvent(new PopStateEvent('popstate'))

it('opening the library adds its address, and closing it returns to where it was opened', () => {
  const back = vi.spyOn(history, 'back').mockImplementation(landed)
  openMusicLibrary()
  expect(musicLibrary.open).toBe(true)
  expect(location.hash).toBe('#/music-lib')
  openMusicLibrary()
  musicLibraryClosed()
  expect(musicLibrary.open).toBe(false)
  expect(back).toHaveBeenCalledTimes(1)
  // opened by its address (a link or a reload): closing leaves Home's address
  history.replaceState(null, '', '#/music-lib')
  expect(followMusicLibraryRoute('#/music-lib')).toBe(true)
  musicLibraryClosed()
  expect(back).toHaveBeenCalledTimes(1)
  expect(location.hash).toBe('#/home')
  // Back to another address closes it
  musicLibrary.open = true
  expect(followMusicLibraryRoute('#/doc-1')).toBe(false)
  expect(musicLibrary.open).toBe(false)
})

it('Open makes a new music tab from a copy, in place of the library in the history', async () => {
  openMusicLibrary()
  const length = history.length
  await openLibraryPiece(
    { name: 'Copper Courtyard', text: '{"format":"gladmusic"}' },
    musicLibrary.session,
  )
  expect(musicLibrary.open).toBe(false)
  expect(created.tabs).toHaveLength(1)
  const tab = created.tabs[0] as unknown as {
    seeded: boolean
    file: { name: string; id: string; bytes: Uint8Array }
  }
  expect(tab.file.name).toBe('Copper Courtyard.gladmusic')
  expect(new TextDecoder().decode(tab.file.bytes)).toBe('{"format":"gladmusic"}')
  expect(tab.seeded).toBe(true)
  // [..., #/doc-1, #/tab-0]: the library's entry became the address it was opened over
  expect(location.hash).toBe('#/tab-0')
  expect(history.length).toBe(length + 1)
  await openLibraryPiece({ name: 'Copper Courtyard', text: '{}' })
  expect((created.tabs[1] as unknown as { file: { id: string } }).file.id).not.toBe(tab.file.id)
})

it('a piece chosen in an opening that ended closes nothing and replaces no score', async () => {
  // review r2 P2-7: Escape while the piece downloaded, then the library opened again
  const back = vi.spyOn(history, 'back').mockImplementation(landed)
  openMusicLibrary({ from: 'doc-1' })
  const ticket = musicLibrary.session
  musicLibraryClosed()
  openMusicLibrary()
  await openLibraryPiece({ name: 'Copper Courtyard', text: '{}' }, ticket)
  // its ticket is void: nothing at all; the library opened since stays open
  expect(musicLibrary.open).toBe(true)
  expect(created.tabs).toHaveLength(0)
  expect(created.replaced).not.toHaveBeenCalled()
  back.mockRestore()
})

it("a piece from Home's Music strip never replaces the score an earlier opening came from", async () => {
  // review r4 P2: the library opened from a blank score, dismissed, then a Home strip piece
  const back = vi.spyOn(history, 'back').mockImplementation(landed)
  openMusicLibrary({ from: 'doc-1' })
  musicLibraryClosed()
  expect(musicLibrary.from).toBe('doc-1')
  await openLibraryPiece({ name: 'Copper Courtyard', text: '{}' })
  expect(created.replaced).not.toHaveBeenCalled()
  expect(created.tabs).toHaveLength(1)
  // review r5 P2: a strip piece arriving after See all opened the library leaves it open
  openMusicLibrary()
  await openLibraryPiece({ name: 'Copper Courtyard', text: '{}' })
  expect(musicLibrary.open).toBe(true)
  expect(created.tabs).toHaveLength(2)
  // and Settings (followed before the music library) ends an opening: its piece is void
  const ticket = musicLibrary.session
  musicLibraryLeft('#/settings')
  expect(musicLibrary.open).toBe(false)
  expect(musicLibrary.session).toBe(ticket + 1)
  back.mockRestore()
})

it('the score a piece replaces is the one the address names when it arrives', async () => {
  // review r3: an edited address names another empty score
  const back = vi.spyOn(history, 'back').mockImplementation(landed)
  openMusicLibrary({ from: 'nowhere' })
  const ticket = musicLibrary.session
  musicLibrary.from = 'doc-1'
  await openLibraryPiece({ name: 'Copper Courtyard', text: '{}' }, ticket)
  expect(created.replaced).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'doc-1' }),
    expect.anything(),
  )
  back.mockRestore()
})

it('the shell opens the library at an address with parameters and keeps them current', () => {
  const back = vi.spyOn(history, 'back').mockImplementation(landed)
  history.replaceState(null, '', '#/music-lib?q=rain+%26+snow&mood=calm')
  expect(followMusicLibraryRoute(location.hash)).toBe(true)
  expect(musicLibrary.open).toBe(true)
  // the raw parameters, not decoded: `%26` is part of the search
  expect(musicLibrary.params).toBe('q=rain+%26+snow&mood=calm')
  // the view's changes replace the address, so Back still closes the library in one step
  const length = history.length
  musicLibraryViewChanged('q=rain&sort=name')
  expect(location.hash).toBe('#/music-lib?q=rain&sort=name')
  expect(musicLibrary.params).toBe('q=rain&sort=name')
  musicLibraryViewChanged('')
  expect(location.hash).toBe('#/music-lib')
  expect(history.length).toBe(length)
  // an edited address while open
  history.replaceState(null, '', '#/music-lib?style=celtic')
  expect(followMusicLibraryRoute(location.hash)).toBe(true)
  expect(musicLibrary.params).toBe('style=celtic')
  musicLibraryClosed()
  expect(location.hash).toBe('#/home')
  expect(back).not.toHaveBeenCalled()
  // opened from Home: a fresh view, whatever the last one was
  openMusicLibrary()
  expect(musicLibrary.params).toBe('')
  expect(location.hash).toBe('#/music-lib')
  // a closed library ignores a late change
  musicLibrary.open = false
  history.replaceState(null, '', '#/doc-1')
  musicLibraryViewChanged('q=late')
  expect(location.hash).toBe('#/doc-1')
})

it('an address naming a tab that is not open loses it at once, its own parameters kept', () => {
  vi.spyOn(history, 'back').mockImplementation(landed)
  history.replaceState(null, '', '#/music-lib?mood=calm&new=closed-tab')
  expect(followMusicLibraryRoute(location.hash)).toBe(true)
  expect(musicLibrary.from).toBe('')
  expect(location.hash).toBe('#/music-lib?mood=calm')
  // the parameter read as the address reads it, an encoded name too
  history.replaceState(null, '', '#/music-lib?mood=calm&%6Eew=closed-tab')
  expect(followMusicLibraryRoute(location.hash)).toBe(true)
  expect(location.hash).toBe('#/music-lib?mood=calm')
  musicLibraryClosed()
})

it("a piece's Download is saved as every export, with its format's type", async () => {
  const bytes = new Uint8Array([80, 75])
  await downloadLibraryFile({ name: 'Für Elise, WoO 59.mxl', bytes })
  expect(exported).toHaveBeenCalledOnce()
  const file = exported.mock.calls[0]![0] as { name: string; bytes: Uint8Array; mimeType: string }
  expect(file).toMatchObject({ name: 'Für Elise, WoO 59.mxl', bytes })
  expect(file.mimeType).toBe('application/vnd.recordare.musicxml')
  expect(created.tabs).toEqual([])
})

it('a search opens the library with its words in the address and the view', () => {
  openMusicLibrary({ query: 'Ode to Joy: finale' })
  expect(musicLibrary.open).toBe(true)
  expect(musicLibrary.params).toBe('q=Ode+to+Joy%3A+finale')
  expect(location.hash).toBe('#/music-lib?q=Ode+to+Joy%3A+finale')
  musicLibrary.open = false
  history.replaceState(null, '', '#/home')
  openMusicLibrary({ query: '' })
  expect(musicLibrary.params).toBe('')
  expect(location.hash).toBe('#/music-lib')
})
