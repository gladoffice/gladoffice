// SPDX-License-Identifier: Apache-2.0
// Home's Music strip (docs/spec/shell.md, Home › Music).
import { readFile } from 'node:fs/promises'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fireEvent, within } from '@testing-library/dom'
import { flushSync, mount, unmount } from 'svelte'
import type { LibraryCatalog, LibraryPiece } from '@gladoffice/music-library'
import { workspace } from './fake-shell.svelte'
import { FakePlayer } from './fake-player.svelte'
import { composerName, loadComposerNames } from '@gladoffice/music-library/composers'
import { LibraryFiles } from '@gladoffice/music-library/files'
import { SoundOutputError } from '@gladoffice/platform/sound-output'

vi.mock('../../src/lib/workspace.svelte', async () => {
  const { workspace } = await import('./fake-shell.svelte')
  return { workspace }
})
const files = vi.hoisted(() => ({
  catalog: vi.fn<() => Promise<unknown>>(),
  names: vi.fn<(lang: string, langs: readonly string[]) => Promise<unknown>>(),
  piece: vi.fn(async (id: string) => `score of ${id}`),
}))
const openMusicPiece = vi.hoisted(() => vi.fn(async (_id: string) => {}))
const openMusicLibrary = vi.hoisted(() => vi.fn((_options?: { query?: string }) => {}))
vi.mock('../../src/lib/music-library.svelte', () => ({
  newLibraryFiles: async () => files,
  openMusicPiece,
  openMusicLibrary,
}))

import HomeMusic from '../../src/components/HomeMusic.svelte'
import { seededRandom } from '../../src/home-music'
import { setLanguage } from '../../src/i18n/runtime.svelte'

/** the package's files as Home reads them, the classical shard joined in */
const disk = new LibraryFiles(
  async (url) =>
    new Response(
      await readFile(`../../packages/music-library/library/${url.split('/library/')[1]}`),
    ),
)
const catalog: LibraryCatalog = await disk.catalog()
const zhNames = (await disk.names('zh', catalog.nameLangs))!
let component: ReturnType<typeof mount> | undefined

beforeEach(() => {
  vi.clearAllMocks()
  workspace.active = 'home'
  files.catalog.mockResolvedValue(catalog)
  files.names.mockImplementation(async (lang) => (lang === 'zh' ? zhNames : null))
  history.replaceState(null, '', '#/home')
})
afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
  await setLanguage('en')
})

function show(props: Record<string, unknown> = {}) {
  const target = document.createElement('div')
  document.body.append(target)
  component = mount(HomeMusic, { target, props: { random: seededRandom(3), ...props } })
  flushSync()
  return target
}
const items = (target: HTMLElement) => [...target.querySelectorAll('.home-music-item')]

it('the Home music strip shows localized titles, short composers and full tooltips', async () => {
  const target = show()
  expect(within(target).getByRole('heading', { name: 'Music' })).toBeTruthy()
  await vi.waitFor(() => expect(items(target)).toHaveLength(10))
  const ids = items(target).map((item) => item.querySelector('a')!.getAttribute('href'))
  for (const href of ids) expect(href).toMatch(/^#\/new\/music\?piece=classical-/)
  const first = items(target)[0]!
  const id = new URLSearchParams(first.querySelector('a')!.href.split('?')[1]).get('piece')!
  const piece = catalog.pieces.find((entry) => entry.id === id)!
  const composer = catalog.authors[piece.author]!
  expect(first.querySelector('.home-music-title')!.textContent).toBe(piece.name)
  const english = await loadComposerNames('en')
  expect(first.querySelector('.home-music-composer')!.textContent).toBe(
    composerName(composer, english, { short: true }),
  )
  expect(english.get(composer)).toBeDefined()
  const link = first.querySelector('a')!
  expect(link.title).toBe(`${piece.name} — ${composer}`)
  // the name starts with what the link shows (WCAG 2.5.3, accessibility.md, Label in name)
  const short = composerName(composer, english, { short: true })
  expect(short).not.toBe(composer)
  expect(link.getAttribute('aria-label')).toBe(`${piece.name}, ${short} (${composer})`)
  // axe joins a link's text nodes as they are: without the space the title and the composer
  // run into one word that the name does not hold
  expect(link.textContent).toBe(`${piece.name} ${short}`)

  await setLanguage('zh')
  flushSync()
  await vi.waitFor(() =>
    expect(items(target)[0]!.querySelector('.home-music-title')!.textContent).toBe(
      zhNames.pieces[id]![0],
    ),
  )
  expect(within(target).getByRole('heading', { name: '音乐' })).toBeTruthy()
  // composers in the interface language too: short on the item, full in the tooltip
  const chinese = await loadComposerNames('zh')
  await vi.waitFor(() =>
    expect(items(target)[0]!.querySelector('.home-music-composer')!.textContent).toBe(
      composerName(composer, chinese, { short: true }),
    ),
  )
  expect(composerName(composer, chinese)).not.toBe(composer)
  expect(items(target)[0]!.querySelector('a')!.title).toBe(
    `${zhNames.pieces[id]![0]} — ${composerName(composer, chinese)}`,
  )
  // the same draw, only renamed
  expect(items(target).map((item) => item.querySelector('a')!.getAttribute('href'))).toEqual(ids)
  expect(files.catalog).toHaveBeenCalledTimes(1)
})

it('long Home music titles and composers are clamped and keep the full text in the tooltip', async () => {
  const long: LibraryPiece = {
    ...catalog.pieces.find((piece) => piece.collection === 'classical')!,
    id: 'classical-long',
    name: 'A Very Long Title — Symphony No. 99 in E-flat major, Op. 1234, IV: Allegro ma non troppo, con brio e molto vivace',
    author: 0,
    popularity: 100,
  }
  files.catalog.mockResolvedValue({
    ...catalog,
    authors: ['Johann Georg Christoph Friedrich Maximilian von Langername-Unterberger'],
    pieces: [long],
  })
  const target = show()
  await vi.waitFor(() => expect(items(target)).toHaveLength(1))
  const item = items(target)[0] as HTMLElement
  const title = item.querySelector<HTMLElement>('.home-music-title')!
  const composer = item.querySelector<HTMLElement>('.home-music-composer')!
  expect(title.textContent).toBe(long.name)
  // an author the composer registry does not know is shown as stored
  expect(composer.textContent).toBe(
    'Johann Georg Christoph Friedrich Maximilian von Langername-Unterberger',
  )
  const css = await readFile('src/components/HomeMusic.svelte', 'utf8')
  const rule = (selector: string) => new RegExp(`\\${selector} \\{([^}]*)\\}`).exec(css)?.[1] ?? ''
  expect(rule('.home-music-title')).toMatch(/-webkit-line-clamp: 2/)
  expect(rule('.home-music-title')).toMatch(/overflow: hidden/)
  expect(rule('.home-music-composer')).toMatch(/text-overflow: ellipsis/)
  expect(rule('.home-music-composer')).toMatch(/white-space: nowrap/)
  expect(rule('.home-music-item')).toMatch(/width: 208px/)
  const full = `${long.name} — Johann Georg Christoph Friedrich Maximilian von Langername-Unterberger`
  expect(item.querySelector('a')!.title).toBe(full)
  // the short name is the full one here, so the name says it once
  expect(
    within(item).getByRole('link', {
      name: `${long.name}, Johann Georg Christoph Friedrich Maximilian von Langername-Unterberger`,
    }),
  ).toBeTruthy()
})

it('Home music Play toggles to Stop, plays one piece at a time and stops when Home is left', async () => {
  const player = new FakePlayer()
  let release!: () => void
  const loadPlayer = vi.fn(
    () => new Promise<FakePlayer>((resolve) => (release = () => resolve(player))),
  )
  const target = show({ loadPlayer })
  await vi.waitFor(() => expect(items(target)).toHaveLength(10))
  expect(loadPlayer).not.toHaveBeenCalled()
  const [first, second] = items(target) as HTMLElement[]
  const name = (item: HTMLElement) => item.querySelector('.home-music-title')!.textContent!
  await fireEvent.click(within(first!).getByRole('button', { name: `Play ${name(first!)}` }))
  flushSync()
  // the player's code loads on the first Play; meanwhile a spinner and Stop
  expect(loadPlayer).toHaveBeenCalledTimes(1)
  expect(first!.querySelector('.home-music-spinner')).not.toBeNull()
  expect(within(first!).getByRole('button', { name: `Stop ${name(first!)}` })).toBeTruthy()
  release()
  await vi.waitFor(() =>
    expect(first!.querySelector('.home-music-play')!.getAttribute('data-state')).toBe('stop'),
  )
  expect(player.current).toBe(first!.querySelector('a')!.href.split('piece=')[1])
  await fireEvent.click(within(second!).getByRole('button', { name: `Play ${name(second!)}` }))
  flushSync()
  expect(within(first!).getByRole('button', { name: `Play ${name(first!)}` })).toBeTruthy()
  expect(within(second!).getByRole('button', { name: `Stop ${name(second!)}` })).toBeTruthy()
  expect(loadPlayer).toHaveBeenCalledTimes(1)
  await fireEvent.click(within(second!).getByRole('button', { name: `Stop ${name(second!)}` }))
  flushSync()
  expect(player.status).toBe('idle')
  await fireEvent.click(within(second!).getByRole('button', { name: `Play ${name(second!)}` }))
  flushSync()
  expect(player.status).toBe('playing')
  workspace.active = 'doc-1'
  flushSync()
  expect(player.status).toBe('idle')
  await unmount(component!)
  component = undefined
  expect(player.disposed).toBe(true)
})

it('Home music says what to connect when no sound output opens, until the next Play', async () => {
  const player = new FakePlayer()
  const target = show({ loadPlayer: async () => player })
  await vi.waitFor(() => expect(items(target)).toHaveLength(10))
  const play = items(target)[0]!.querySelector('.home-music-play')!
  await fireEvent.click(play)
  await vi.waitFor(() => expect(player.status).toBe('playing'))
  const alert = () => within(target).queryByRole('alert')
  expect(alert()).toBeNull()
  // as PreviewPlayer ends a piece that no output opened for
  player.status = 'idle'
  player.error = new SoundOutputError()
  await vi.waitFor(() =>
    expect(alert()?.textContent).toMatch(/^The browser could not open a sound output/),
  )
  player.error = null
  flushSync()
  expect(alert()).toBeNull()
})

it('a Home music item is a link to its piece that opens it on a plain click only', async () => {
  const target = show()
  await vi.waitFor(() => expect(items(target)).toHaveLength(10))
  const link = items(target)[0]!.querySelector('a')!
  const id = new URLSearchParams(link.getAttribute('href')!.split('?')[1]).get('piece')!
  expect(await fireEvent.click(link, { ctrlKey: true })).toBe(true)
  expect(await fireEvent.click(link, { button: 1 })).toBe(true)
  expect(openMusicPiece).not.toHaveBeenCalled()
  expect(await fireEvent.click(link)).toBe(false)
  expect(openMusicPiece).toHaveBeenCalledWith(id, expect.any(Promise))
  // Play is not part of the link
  expect(link.contains(items(target)[0]!.querySelector('button'))).toBe(false)
})

it('the Home music search opens the library with its words and See all opens the library', async () => {
  const target = show()
  const heading = target.querySelector<HTMLElement>('.home-music-heading')!
  // the Home template search's markup
  const form = within(heading).getByRole('search')
  const input = within(form).getByRole('searchbox', { name: 'Search music' })
  expect(input.id).toBe('music-search')
  expect(input.getAttribute('placeholder')).toBe('Search music')
  expect(input.getAttribute('enterkeyhint')).toBe('search')
  expect(form.querySelector('.search-field > input + button[type="submit"]')).toBe(
    within(form).getByRole('button', { name: 'Search music' }),
  )
  await fireEvent.input(input, { target: { value: '  Ode to Joy ' } })
  expect(await fireEvent.submit(form)).toBe(false)
  expect(openMusicLibrary).toHaveBeenLastCalledWith({ query: 'Ode to Joy' })
  await fireEvent.input(input, { target: { value: '' } })
  await fireEvent.submit(form)
  expect(openMusicLibrary).toHaveBeenLastCalledWith({ query: '' })

  const seeAll = heading.querySelector<HTMLAnchorElement>('[data-see-all]')!
  expect(seeAll.getAttribute('href')).toBe('#/music-lib')
  const total = catalog.pieces.length
  await vi.waitFor(() =>
    expect(seeAll.textContent!.trim()).toBe(`See all ${total.toLocaleString('en')} pieces`),
  )
  const arrow = seeAll.querySelector('svg')!
  expect(arrow.getAttribute('aria-hidden')).toBe('true')
  expect(arrow.classList.contains('directional-icon')).toBe(true)
  openMusicLibrary.mockClear()
  // a modified click is the browser's
  expect(await fireEvent.click(seeAll, { button: 1 })).toBe(true)
  expect(await fireEvent.click(seeAll, { ctrlKey: true })).toBe(true)
  expect(openMusicLibrary).not.toHaveBeenCalled()
  expect(await fireEvent.click(seeAll)).toBe(false)
  expect(openMusicLibrary).toHaveBeenLastCalledWith()
  await setLanguage('de')
  flushSync()
  await vi.waitFor(() => expect(seeAll.textContent).toContain(total.toLocaleString('de')))
})

it('the Home music arrows scroll the row by most of its width, back and forward', async () => {
  const target = show()
  await vi.waitFor(() => expect(items(target)).toHaveLength(10))
  const row = target.querySelector<HTMLElement>('.home-music-row')!
  let left = 0
  Object.defineProperties(row, {
    clientWidth: { configurable: true, get: () => 500 },
    scrollWidth: { configurable: true, get: () => 2000 },
    scrollLeft: { configurable: true, get: () => left },
  })
  const scrollBy = vi.fn((options: ScrollToOptions) => {
    left += options.left ?? 0
    row.dispatchEvent(new Event('scroll'))
  })
  row.scrollBy = scrollBy as never
  row.dispatchEvent(new Event('scroll'))
  flushSync()
  expect(within(target).queryByRole('button', { name: 'Scroll back' })).toBeNull()
  fireEvent.click(within(target).getByRole('button', { name: 'Scroll forward' }))
  flushSync()
  expect(scrollBy.mock.calls[0]![0]).toMatchObject({ left: 400 })
  fireEvent.click(within(target).getByRole('button', { name: 'Scroll back' }))
  flushSync()
  expect(scrollBy.mock.calls[1]![0]).toMatchObject({ left: -400 })
  expect(left).toBe(0)
})

// docs/spec/shell.md, Home › Music › Loading
it("the Home music section keeps the placeholder's box without its own styles", async () => {
  const declarations = (css: string, selector: string) =>
    [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, head]) => head!.split(',').some((part) => part.trim() === selector))
      .map(([, , body]) => body)
      .join(';')
  const page = declarations(await readFile('src/panels.css', 'utf8'), '.home-music-section')
  const placeholder = declarations(await readFile('src/panels.css', 'utf8'), '.music-placeholder')
  for (const property of ['margin-top', 'min-height']) {
    const value = new RegExp(`${property}:\\s*([^;]+)`)
    expect(placeholder.match(value)?.[1], property).toBeTruthy()
    expect(page.match(value)?.[1], property).toBe(placeholder.match(value)?.[1])
  }
  // the strip's chunk sets no margin of its own that could differ
  const own = declarations(
    await readFile('src/components/HomeMusic.svelte', 'utf8'),
    '.home-music-section',
  )
  expect(own).not.toMatch(/margin/)
})

// docs/spec/shell.md, Icon hover motion
it('the Home music play triangle, search and arrows carry their hover motion', async () => {
  const target = show()
  await vi.waitFor(() => expect(items(target)).toHaveLength(10))
  const motion = (control: Element | null) =>
    control?.querySelector('svg')?.getAttribute('data-icon-motion')
  expect(motion(items(target)[0]!.querySelector('.home-music-play'))).toBe('play')
  expect(motion(within(target).getByRole('button', { name: 'Search music' }))).toBe('search')
  expect(motion(target.querySelector('[data-see-all]'))).toBe('arrow-right')
  const row = target.querySelector<HTMLElement>('.home-music-row')!
  Object.defineProperties(row, {
    clientWidth: { configurable: true, get: () => 500 },
    scrollWidth: { configurable: true, get: () => 2000 },
  })
  row.dispatchEvent(new Event('scroll'))
  flushSync()
  expect(motion(within(target).getByRole('button', { name: 'Scroll forward' }))).toBe('arrow-right')
  // the pieces' own links move nothing
  expect(items(target)[0]!.querySelector('.home-music-open [data-icon-motion]')).toBeNull()
})
