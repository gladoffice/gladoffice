// SPDX-License-Identifier: Apache-2.0
// Home's saved layout (docs/spec/shell.md, Home choices; Batch convert page).
import { afterEach, expect, it, vi } from 'vitest'
import { homeCards, readHomeLayout } from '../src/home-layout'

afterEach(() => vi.unstubAllGlobals())

const saved = (layout: unknown) =>
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(layout), setItem: () => {} })

it('a layout saved before Batch convert gets it after Other viewers/editors', () => {
  // a layout moved Other viewers/editors to the front and hid it
  const before = homeCards.filter((id) => id !== 'convert' && id !== 'viewers')
  saved({
    version: 1,
    hidden: ['viewers'],
    sections: ['templates', 'music', 'recent'],
    cards: ['viewers', ...before],
  })
  const layout = readHomeLayout()
  expect(layout.cards).toEqual(['viewers', 'convert', ...before])
  expect(layout.hidden).toEqual(['viewers'])
  // the default order ends with the two page cards
  expect(homeCards.slice(-2)).toEqual(['viewers', 'convert'])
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
