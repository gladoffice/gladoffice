// SPDX-License-Identifier: Apache-2.0
// Replace picture › Suggested (docs/spec/editors.md, Library pictures).
// @vitest-environment jsdom
import { render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createImage, createText } from '../../utils/factory'
import type { TemplateMeta } from '../../types'
import type { PictureChoice, PictureLibrary } from '../config'
import SuggestedPictures from './SuggestedPictures.svelte'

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
  doc.template = 'poster-ukiyo'
  doc.pages[0]!.elements = [
    hero,
    createImage({ id: 'other', src: 'data:image/png;base64,AAAA', picture: 'other.webp' }),
    createText({ id: 't', text: 'Title', x: 20, y: 100, width: 200, height: 100 }),
  ]
  editor.loadDoc(doc)
})

/** a library answering two pictures, recording what it was asked */
function library(asked: unknown[]): PictureLibrary {
  return {
    choose: async () => [],
    async candidates(slot, style, options) {
      asked.push({ slot, style, seed: options.seed, exclude: options.exclude, n: options.n })
      return [
        { name: 'a.webp', aspect: 1.5, textSide: 'left', thumb: true },
        { name: 'b.webp', aspect: 0.75, textSide: 'none', thumb: false },
      ]
    },
    url: (name, options) => `https://img.example/${options?.thumb ? 'thumb/' : ''}${name}`,
  }
}

const templates = {
  index: [{ id: 'poster-ukiyo', category: 'poster' }],
  loadCategory: async () =>
    [{ id: 'poster-ukiyo', styles: ['ukiyo-e', 'woodcut'] }] as unknown as TemplateMeta[],
}

describe('suggested pictures', () => {
  it("the replace menu suggests pictures ranked by the template's styles", async () => {
    const asked: unknown[] = []
    const picked: PictureChoice[] = []
    render(SuggestedPictures, {
      img: hero,
      pictures: library(asked),
      templates,
      onPick: (c: PictureChoice) => picked.push(c),
    })
    await vi.waitFor(() =>
      expect(document.querySelector('[data-suggested-picture="b.webp"]')).toBeTruthy(),
    )
    expect(asked).toEqual([
      {
        slot: {
          width: 600,
          height: 400,
          picture: 'own.webp',
          text: 'left',
          styles: ['ukiyo-e', 'woodcut'],
        },
        style: 'ukiyo-e',
        seed: 'poster-ukiyo',
        exclude: ['own.webp', 'other.webp'],
        n: 12,
      },
    ])
    const srcs = [
      ...document.querySelectorAll<HTMLImageElement>('[data-suggested-pictures] img'),
    ].map((img) => img.getAttribute('src'))
    expect(srcs).toEqual(['https://img.example/thumb/a.webp', 'https://img.example/b.webp'])
    document.querySelector<HTMLElement>('[data-suggested-picture="b.webp"]')!.click()
    flushSync()
    expect(picked.map((c) => c.name)).toEqual(['b.webp'])
  })

  it('a document without a template still gets suggestions', async () => {
    editor.mapDocument((d) => {
      delete d.template
    })
    const asked: { style: string; seed: string }[] = []
    render(SuggestedPictures, {
      img: hero,
      pictures: library(asked),
      templates,
      onPick: () => {},
    })
    await vi.waitFor(() => expect(asked).toHaveLength(1))
    expect(asked[0]).toMatchObject({ style: '', seed: editor.doc.id })
  })

  it('the suggestions stay when the same picture is edited', async () => {
    const asked: unknown[] = []
    const props = createComponentProps({
      img: hero,
      pictures: library(asked),
      templates,
      onPick: () => {},
    })
    render(SuggestedPictures, { props })
    const first = () => document.querySelector('[data-suggested-picture="a.webp"]')
    await vi.waitFor(() => expect(first()).toBeTruthy())
    props.img = { ...hero, opacity: 0.5 }
    flushSync()
    expect(first()).toBeTruthy()
    expect(asked).toHaveLength(1)
  })

  it('a library that cannot load says so', async () => {
    const pictures: PictureLibrary = {
      choose: async () => [],
      candidates: async () => Promise.reject(new Error('offline')),
      url: (name) => name,
    }
    render(SuggestedPictures, { img: hero, pictures, onPick: () => {} })
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('Suggested images could not be loaded.'),
    )
  })
})
