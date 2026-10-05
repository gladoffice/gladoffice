import { describe, expect, it } from 'vitest'
import { loadCatalog, validateTemplate } from '../scripts/validate-core.mjs'

const cat = loadCatalog()
const img = (src: string) => ({
  id: 'i1',
  type: 'image',
  x: 0,
  y: 0,
  width: 100,
  height: 100,
  rotation: 0,
  opacity: 1,
  src,
  cropX: 0.5,
  cropY: 0.5,
  cropScale: 1,
  radius: 0,
  flipH: false,
  flipV: false,
  filters: {
    brightness: 100,
    contrast: 100,
    saturate: 100,
    blur: 0,
    grayscale: 0,
    sepia: 0,
    hueRotate: 0,
  },
})
const tpl = (src: string) => ({
  id: 'poster-asset-test',
  name: 'Asset Test',
  category: 'poster',
  author: 'Test',
  tags: ['a', 'b', 'c'],
  width: 1000,
  height: 1000,
  palette: ['#000000', '#ffffff'],
  i18n: {
    zh: { name: '测试', tags: ['一', '二', '三'] },
    fr: { name: 'Test', tags: ['a', 'b', 'c'] },
  },
  pages: [{ id: 'p1', background: '#ffffff', elements: [img(src), { ...img(''), id: 'i2' }] }],
})

describe('image src rules', () => {
  it('still accepts empty placeholders and data URLs', () => {
    expect(validateTemplate(tpl(''), 'poster-asset-test.json', cat)).toEqual([])
    expect(
      validateTemplate(tpl('data:image/png;base64,AA'), 'poster-asset-test.json', cat),
    ).toEqual([])
  })
  it('rejects remote and relative URLs', () => {
    expect(
      validateTemplate(tpl('https://x.y/z.png'), 'poster-asset-test.json', cat).join(),
    ).toMatch(/src/)
    expect(validateTemplate(tpl('img/z.png'), 'poster-asset-test.json', cat).join()).toMatch(/src/)
  })
  it('rejects an asset: ref that is not in the store', () => {
    expect(
      validateTemplate(tpl('asset:does-not-exist.webp'), 'poster-asset-test.json', cat).join(),
    ).toMatch(/missing file|not registered/)
  })
})
