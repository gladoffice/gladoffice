// SPDX-License-Identifier: Apache-2.0
// Home's saved layout (docs/spec/shell.md, Home choices; Batch convert page).
import { afterEach, expect, it, vi } from 'vitest'
import { homeCards, readHomeLayout } from '../src/home-layout'

afterEach(() => vi.unstubAllGlobals())

const saved = (layout: unknown) =>
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(layout), setItem: () => {} })

it('a layout saved before Batch convert gets it after Other viewers', () => {
  // a layout moved Other viewers to the front and hid it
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
