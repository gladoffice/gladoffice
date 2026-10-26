// SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fireEvent, within } from '@testing-library/dom'
import { flushSync, mount, unmount } from 'svelte'
import { workspace } from './fake-shell.svelte'

vi.mock('../../src/lib/workspace.svelte', async () => {
  const { workspace } = await import('./fake-shell.svelte')
  return {
    workspace,
    recent: { files: [], loaded: false, sort: 'date', starred: [] },
    clearRecent: vi.fn(),
    forgetRecent: vi.fn(),
    setRecentSort: vi.fn(),
    toggleStar: vi.fn(),
    createTab: vi.fn(),
    activate: vi.fn(),
    openFile: vi.fn(),
    openFiles: vi.fn(),
  }
})
// The template shelf is independent of the music card's real catalogue request.
vi.mock('../../src/components/TemplateShelf.svelte', () => ({ default: () => {} }))
vi.mock('@gladoffice/templates', () => ({ templateLibrary: { index: [] } }))

import Home from '../../src/components/Home.svelte'
import { homeCategories } from '../../src/file-kind'
import { setLanguage } from '../../src/i18n/runtime.svelte'
import { musicLibrary } from '../../src/lib/music-library.svelte'

const catalogue = await readFile('../../packages/music-library/library/catalog.json', 'utf8')
const pieceCount = JSON.parse(catalogue).pieces.length as number
let component: ReturnType<typeof mount> | undefined
let idle: IdleRequestCallback | undefined

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  workspace.active = 'home'
  musicLibrary.open = false
  history.replaceState(null, '', '#/home')
  idle = undefined
  vi.stubGlobal(
    'requestIdleCallback',
    vi.fn((callback: IdleRequestCallback) => {
      idle = callback
      return 1
    }),
  )
  vi.stubGlobal(
    'cancelIdleCallback',
    vi.fn(() => {
      idle = undefined
    }),
  )
})

afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  await setLanguage('en')
})

function showHome() {
  const target = document.createElement('div')
  document.body.append(target)
  component = mount(Home, { target })
  flushSync()
  return target
}

function runIdle() {
  idle?.({ didTimeout: false, timeRemaining: () => 50 })
  flushSync()
}

it('Home lazily shows the catalogue piece count, switches its language and opens the music library', async () => {
  let respond!: (response: Response) => void
  const fetcher = vi.fn(
    (_url: string) =>
      new Promise<Response>((resolve) => {
        respond = resolve
      }),
  )
  vi.stubGlobal('fetch', fetcher)
  workspace.active = 'doc-1'
  const target = showHome()
  expect(idle).toBeUndefined()
  expect(fetcher).not.toHaveBeenCalled()

  // Return from an editor: Home paints its cards before its idle work starts.
  workspace.active = 'home'
  flushSync()
  const badge = () => target.querySelector('.create-card.music .card-templates')
  expect(target.querySelector('.create-card.music')).not.toBeNull()
  expect(badge()).toBeNull()
  expect(fetcher).not.toHaveBeenCalled()
  runIdle()
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1))
  expect(fetcher.mock.calls[0]?.[0]).toMatch(/\/music-library\/library\/catalog\.json$/)
  expect(badge()).toBeNull()

  respond(new Response(catalogue))
  await vi.waitFor(() =>
    expect(badge()?.textContent).toBe(
      `${new Intl.NumberFormat('en-US').format(pieceCount)} pieces`,
    ),
  )
  await setLanguage('fr')
  flushSync()
  expect(badge()?.textContent).toBe(`${new Intl.NumberFormat('fr-FR').format(pieceCount)} morceaux`)
  await setLanguage('zh-TW')
  flushSync()
  expect(badge()?.textContent).toBe(`${new Intl.NumberFormat('zh-TW').format(pieceCount)}首樂曲`)
  expect(fetcher).toHaveBeenCalledTimes(1)

  await fireEvent.click(within(target).getByRole('button', { name: '音樂庫' }))
  expect(musicLibrary.open).toBe(true)
  expect(location.hash).toBe('#/music-library')
})

it('leaving Home cancels its pending music catalogue load', () => {
  const fetcher = vi.fn()
  vi.stubGlobal('fetch', fetcher)
  showHome()
  expect(idle).toBeTypeOf('function')
  workspace.active = 'doc-1'
  flushSync()
  expect(cancelIdleCallback).toHaveBeenCalledWith(1)
  expect(idle).toBeUndefined()
  expect(fetcher).not.toHaveBeenCalled()
})

it('Home template library labels follow live language changes', async () => {
  const target = showHome()
  const labels = [
    ['en', 'Presentation templates', 'All templates', 'Website templates'],
    ['fr', 'Modèles de présentation', 'Tous les modèles', 'Modèles de sites web'],
    ['zh-TW', '簡報範本', '全部範本', '網站範本'],
  ] as const
  for (const [lang, ...names] of labels) {
    await setLanguage(lang)
    flushSync()
    for (const [index, id] of ['slides', 'design', 'web'].entries()) {
      const slot = target.querySelector(`.create-card[data-kind="${id}"]`)!.parentElement!
      const button = within(slot).getByRole('button', { name: names[index] })
      expect(button.title).toBe(names[index])
    }
  }
})

it('a failed music count request leaves the library button working without a false count', async () => {
  const fetcher = vi.fn(async () => new Response(null, { status: 503 }))
  vi.stubGlobal('fetch', fetcher)
  const target = showHome()
  runIdle()
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1))
  expect(target.querySelector('.create-card.music .card-templates')).toBeNull()
  await fireEvent.click(within(target).getByRole('button', { name: 'Music library' }))
  expect(musicLibrary.open).toBe(true)
  expect(location.hash).toBe('#/music-library')
})

it('format bubbles immediately explain every format on hover and update their language', async () => {
  const target = showHome()
  for (const category of homeCategories) {
    for (const [type, formats, prefix] of [
      ['opensAndSaves', category.opensAndSaves, 'Opens and saves:'],
      ['exportsOnly', category.exports, 'Exports:'],
    ] as const) {
      const bubble = target.querySelector<HTMLButtonElement>(
        `.card-formats.${category.id}[data-formats="${type}"]`,
      )!
      expect(bubble.hasAttribute('title')).toBe(false)
      fireEvent.pointerEnter(bubble)
      flushSync()
      const tip = within(document.body).getByRole('tooltip')
      expect(tip.textContent).toBe(`${prefix} ${formats.join(' ')}`)
      expect(bubble.getAttribute('aria-describedby')).toBe(tip.id)
      fireEvent.pointerLeave(bubble)
      flushSync()
      expect(within(document.body).queryByRole('tooltip')).toBeNull()
    }
  }
  const bubble = target.querySelector<HTMLButtonElement>('.card-formats.docs')!
  bubble.focus()
  flushSync()
  await setLanguage('fr')
  flushSync()
  expect(within(document.body).getByRole('tooltip').textContent).toBe(
    'Ouvre et enregistre : .docx .doc .odt .docm .dotx .dotm .rtf',
  )
  await setLanguage('ar')
  flushSync()
  const formats = within(document.body).getByRole('tooltip').querySelector('bdi')!
  expect(formats.dir).toBe('ltr')
  expect(formats.textContent).toBe('.docx .doc .odt .docm .dotx .dotm .rtf')
})

it('format bubbles show their tooltip on focus or tap and dismiss on blur, leave or Escape', () => {
  const target = showHome()
  const bubble = target.querySelector<HTMLButtonElement>('.card-formats.docs')!
  const tip = () => within(document.body).queryByRole('tooltip')
  bubble.focus()
  flushSync()
  expect(tip()).not.toBeNull()
  fireEvent.keyDown(bubble, { key: 'Escape' })
  flushSync()
  expect(tip()).toBeNull()
  expect(bubble.hasAttribute('aria-describedby')).toBe(false)
  bubble.blur()
  bubble.focus()
  flushSync()
  expect(tip()).not.toBeNull()
  bubble.blur()
  flushSync()
  expect(tip()).toBeNull()
  fireEvent.click(bubble)
  flushSync()
  expect(tip()).not.toBeNull()
  fireEvent.pointerDown(target)
  flushSync()
  expect(tip()).toBeNull()
})
