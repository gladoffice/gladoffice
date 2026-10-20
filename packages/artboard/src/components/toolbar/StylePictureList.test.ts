// SPDX-License-Identifier: Apache-2.0
// Replace picture › For this style (docs/spec/editors.md, Pictures for a style).
// @vitest-environment jsdom
import { render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createImage, createText } from '../../utils/factory'
import type { PictureChoice, PictureLibrary } from '../config'
import StylePictureList from './StylePictureList.svelte'

const hero = createImage({
  id: 'hero',
  role: 'picture',
  src: 'data:image/png;base64,AAAA',
  picture: 'own.webp',
  width: 600,
  height: 400,
})

beforeEach(() => {
  const doc = createDocument({ width: 800, height: 600 })
  doc.style = { id: 'ukiyo-e', items: {} as never, version: 1 }
  doc.pages[0]!.elements = [
    hero,
    createImage({ id: 'other', src: 'data:image/png;base64,AAAA', picture: 'other.webp' }),
    createText({ id: 't', text: 'Title', x: 20, y: 100, width: 200, height: 100 }),
  ]
  editor.loadDoc(doc)
})

describe('pictures for the document style', () => {
  it("the replace menu lists pictures for the document's style", async () => {
    const asked: unknown[] = []
    const pictures: PictureLibrary = {
      choose: async () => [],
      async candidates(slot, style, options) {
        asked.push({ slot, style, exclude: options.exclude, n: options.n })
        return [
          { name: 'a.webp', aspect: 1.5, textSide: 'left', thumb: true },
          { name: 'b.webp', aspect: 0.75, textSide: 'none', thumb: false },
        ]
      },
      url: (name, options) => `https://img.example/${options?.thumb ? 'thumb/' : ''}${name}`,
    }
    const picked: PictureChoice[] = []
    render(StylePictureList, { img: hero, pictures, onPick: (c: PictureChoice) => picked.push(c) })
    await vi.waitFor(() =>
      expect(document.querySelector('[data-style-picture="b.webp"]')).toBeTruthy(),
    )
    expect(asked).toEqual([
      {
        slot: { width: 600, height: 400, picture: 'own.webp', text: 'left' },
        style: 'ukiyo-e',
        exclude: ['own.webp', 'other.webp'],
        n: 12,
      },
    ])
    const srcs = [...document.querySelectorAll<HTMLImageElement>('[data-style-pictures] img')].map(
      (img) => img.getAttribute('src'),
    )
    expect(srcs).toEqual(['https://img.example/thumb/a.webp', 'https://img.example/b.webp'])
    document.querySelector<HTMLElement>('[data-style-picture="b.webp"]')!.click()
    flushSync()
    expect(picked.map((c) => c.name)).toEqual(['b.webp'])
  })

  it('a library that cannot load says so', async () => {
    const pictures: PictureLibrary = {
      choose: async () => [],
      candidates: async () => Promise.reject(new Error('offline')),
      url: (name) => name,
    }
    render(StylePictureList, { img: hero, pictures, onPick: () => {} })
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('Pictures for this style could not be loaded.'),
    )
  })
})
