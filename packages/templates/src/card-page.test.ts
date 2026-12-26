// SPDX-License-Identifier: MIT
import { expect, it, vi } from 'vitest'
import type { Page } from '@gladoffice/artboard/model'

it("a card's page has small pictures and leaves the template alone", async () => {
  vi.stubEnv('GLADOFFICE_CARD_PICTURES', 'card-pictures/')
  vi.stubGlobal('document', { baseURI: 'https://app.example.test/' })
  const { cardPage } = await import('./card-page')
  const image = (picture?: string) => ({
    type: 'image',
    src: `https://img.test/${picture}`,
    picture,
  })
  const page = {
    elements: [image('sea view.webp'), { type: 'group', children: [image('leaf.svg'), image()] }],
  } as unknown as Page
  const before = structuredClone(page)
  const small = structuredClone(before) as unknown as { elements: { src: string }[] }
  small.elements[0]!.src = 'https://app.example.test/card-pictures/sea%20view.webp'
  expect(cardPage!(page, [])).toEqual(small)
  expect(cardPage!(page, [small.elements[0]!.src])).toEqual(before)
  expect(page).toEqual(before)
})
