// SPDX-License-Identifier: Apache-2.0
// PowerPoint has no CSS filters: a filtered picture goes as a bitmap with its filters
// drawn in (docs/spec/pptx-mapping.md, Export).
import { describe, expect, it, vi } from 'vitest'
import { NEUTRAL_FILTERS, type CanvasElement, type ImageElement } from '../types'
import { createDocument, createImage } from '../utils/factory'
import { imageFilterCss } from '../utils/image-filters'
import { withBakedFilters } from './filter-bake'

const picture = (id: string, filters: Partial<ImageElement['filters']> = {}) =>
  Object.assign(createImage({ src: `data:image/png;base64,${id}` }), {
    id,
    filters: { ...NEUTRAL_FILTERS, ...filters },
  })

describe('picture filters for PowerPoint', () => {
  it('the CSS filter names only the filters that change the picture', () => {
    expect(imageFilterCss(NEUTRAL_FILTERS)).toBe('')
    expect(imageFilterCss({ ...NEUTRAL_FILTERS, grayscale: 100, contrast: 120 })).toBe(
      'contrast(120%) grayscale(100%)',
    )
  })

  it('a filtered picture goes with its filters drawn in, the document unchanged', async () => {
    const doc = createDocument({ name: 'F', width: 800, height: 600 })
    const plain = picture('plain')
    const grey = picture('grey', { grayscale: 100 })
    const inner = picture('inner', { sepia: 50, blur: 2 })
    // a group's own fields do not matter here: only its children are looked at
    const group = { ...createImage(), type: 'group', children: [inner] } as unknown as CanvasElement
    doc.pages[0]!.elements = [plain, grey, group]
    const bake = vi.fn(async (src: string, filter: string) => `baked:${src}:${filter}`)
    const out = await withBakedFilters(doc, bake)
    expect(bake).toHaveBeenCalledTimes(2)
    const [p, g, baked] = out.pages[0]!.elements as [
      ImageElement,
      ImageElement,
      { children: ImageElement[] },
    ]
    expect(p).toBe(plain)
    expect(g.src).toBe('baked:data:image/png;base64,grey:grayscale(100%)')
    expect(g.filters).toEqual(NEUTRAL_FILTERS)
    expect(baked.children[0]!.src).toBe('baked:data:image/png;base64,inner:blur(2px) sepia(50%)')
    // the editor's document keeps its filters
    expect(grey.filters.grayscale).toBe(100)
    expect(grey.src).toBe('data:image/png;base64,grey')
  })

  it('a picture that cannot be drawn keeps its own source and filters', async () => {
    const doc = createDocument({ name: 'F', width: 800, height: 600 })
    doc.pages[0]!.elements = [picture('grey', { grayscale: 100 })]
    const out = await withBakedFilters(doc, async () => null)
    expect(out).toBe(doc)
  })
})

describe('grain for PowerPoint', () => {
  it('a picture with grain goes with its grain drawn in', async () => {
    const doc = createDocument({ name: 'G', width: 800, height: 600 })
    const grainy = Object.assign(picture('grainy'), {
      width: 400,
      grain: { kind: 'film', amount: 0.3, size: 2 },
    }) as ImageElement
    doc.pages[0]!.elements = [grainy]
    const bake = vi.fn(async (src: string) => `baked:${src}`)
    const out = await withBakedFilters(doc, bake)
    expect(bake).toHaveBeenCalledWith('data:image/png;base64,grainy', '', {
      grain: { kind: 'film', amount: 0.3, size: 2 },
      shownWidth: 400,
    })
    const baked = out.pages[0]!.elements[0] as ImageElement
    expect(baked.src).toBe('baked:data:image/png;base64,grainy')
    expect(baked.grain).toBeUndefined()
  })
})
