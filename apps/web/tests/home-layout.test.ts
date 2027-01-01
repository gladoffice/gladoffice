// SPDX-License-Identifier: Apache-2.0
// Home's saved layout (docs/spec/shell.md, Home choices; Tools card).
import { afterEach, expect, it, vi } from 'vitest'
import { rememberSite } from '@gladoffice/platform/known-sites'
import { removeLocalPref } from '@gladoffice/platform/local-pref'
import { homeLayoutKey, listHomeCards, readHomeLayout, writeHomeLayout } from '../src/home-layout'
import { pageCards } from '../src/page-cards'

const homeCards = listHomeCards()
afterEach(() => {
  vi.unstubAllGlobals()
  removeLocalPref('gladoffice.content.sites')
})

const saved = (layout: unknown) => {
  const store = new Map([[homeLayoutKey, JSON.stringify(layout)]])
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  })
}

it('a layout saved with Batch convert has Tools in its place, hidden if it was', () => {
  const rest = homeCards.filter((id) => id !== 'tools')
  const sections = ['templates', 'music', 'recent']
  for (const hidden of [['convert', 'docs'], []]) {
    saved({ version: 1, hidden, sections, cards: [rest[0], 'convert', ...rest.slice(1)] })
    const layout = readHomeLayout()
    expect(layout.cards).toEqual([rest[0], 'tools', ...rest.slice(1)])
    expect(layout.hidden).toEqual(hidden.length ? ['tools', 'docs'] : [])
  }
})

it('a layout saved before Tools gets it after Other viewers/editors', () => {
  // a layout moved Other viewers/editors to the front and hid it
  const before = homeCards.filter((id) => id !== 'tools' && id !== 'viewers')
  saved({
    version: 1,
    hidden: ['viewers'],
    sections: ['templates', 'music', 'recent'],
    cards: ['viewers', ...before],
  })
  const layout = readHomeLayout()
  expect(layout.cards).toEqual(['viewers', 'tools', ...before])
  expect(layout.hidden).toEqual(['viewers'])
  // the default order ends with the two page cards
  expect(homeCards.slice(-2)).toEqual(['viewers', 'tools'])
})

it('a layout saved with a Subtitles card, moved or hidden, loads without it', () => {
  // the Subtitle editor went to the Other viewers/editors page (decision 2026-12-31)
  const sections = ['recent', 'templates', 'music']
  const rest = homeCards.filter((id) => id !== 'docs')
  for (const hidden of [['subtitles', 'viewers'], ['viewers']]) {
    saved({ version: 1, hidden, sections, cards: ['subtitles', ...rest, 'docs'] })
    expect(readHomeLayout()).toEqual({
      version: 1,
      hidden: ['viewers'],
      sections,
      cards: [...rest, 'docs'],
    })
  }
})

it('a page card that needs a website is there once one is known, after Website & App', () => {
  expect(homeCards).not.toContain('content')
  expect(pageCards().map(({ id }) => id)).toEqual(['viewers', 'tools'])
  rememberSite({ repository: 'ada/bakery', branch: 'main' })
  const cards = listHomeCards()
  expect(cards).toEqual(homeCards.flatMap((id) => (id === 'web' ? ['web', 'content'] : [id])))
  // the one website opens at once, several are chosen from
  const href = () => pageCards().find(({ id }) => id === 'content')?.href
  expect(href()).toBe('#/content?repository=ada%2Fbakery&branch=main')
  rememberSite({ repository: 'ada/shop' })
  expect(href()).toBe('#/content')
})

it('with blocked storage a hidden card stays hidden when Website content comes in', () => {
  vi.stubGlobal('localStorage', {
    getItem() {
      throw new Error('blocked')
    },
  })
  writeHomeLayout({ ...readHomeLayout(), hidden: ['docs'] })
  rememberSite({ repository: 'ada/bakery' })
  const layout = readHomeLayout()
  expect(layout.hidden).toEqual(['docs'])
  expect(layout.cards).toContain('content')
  removeLocalPref(homeLayoutKey)
})

it('a layout with its own order gets Website content after Website & App', () => {
  const sections = ['templates', 'music', 'recent']
  const moved = ['web', ...homeCards.filter((id) => id !== 'web')]
  saved({ version: 1, hidden: ['web'], sections, cards: moved })
  rememberSite({ repository: 'ada/bakery' })
  const withContent = ['web', 'content', ...moved.slice(1)]
  expect(readHomeLayout()).toMatchObject({ hidden: ['web'], cards: withContent })

  // a layout from a device with a website, restored on one without
  removeLocalPref('gladoffice.content.sites')
  saved({ version: 1, hidden: ['content', 'web'], sections, cards: withContent })
  expect(readHomeLayout()).toMatchObject({ hidden: ['web'], cards: moved })
})
