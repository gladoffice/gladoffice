// SPDX-License-Identifier: MIT
// From the design editor (MIT, same author as GladOffice); see NOTICE.
import { describe, expect, it } from 'vitest'
import { loadCatalog, validateDocument, validateTemplate } from '../scripts/validate-core.mjs'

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
  role: 'picture',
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
  created: '2026-10-12T14:03:22Z',
  uses: [],
  name: 'Asset Test',
  category: 'poster',
  author: 'Claude Opus 5.5 xhigh',
  tags: ['a', 'b', 'c'],
  width: 1000,
  height: 1000,
  palette: ['#000000', '#ffffff'],
  i18n: {
    zh: { name: '测试', tags: ['一', '二', '三'] },
    fr: { name: 'Test', tags: ['a', 'b', 'c'] },
  },
  pages: [
    {
      id: 'p1',
      background: '#ffffff',
      elements: [img(src), { ...img('data:image/png;base64,AA'), id: 'i2' }],
    },
  ],
})

describe('image src rules', () => {
  it('accepts data URLs', () => {
    expect(
      validateTemplate(tpl('data:image/png;base64,AA'), 'poster-asset-test.json', cat),
    ).toEqual([])
  })
  // IMAGES.md, No empty frames (owner decision, 2026-11-10)
  it('a template with an empty picture frame fails validation', () => {
    expect(validateTemplate(tpl(''), 'poster-asset-test.json', cat).join()).toMatch(
      /empty picture frame/,
    )
  })
  // the rule is the template's: a user's design may hold one (the critic reports it)
  it('a design document may hold an empty picture frame', () => {
    const { pages, width, height } = tpl('')
    const doc = { schema: 6, name: 'Mine', width, height, pages }
    expect(validateDocument(doc, cat).errors.join()).not.toMatch(/empty picture frame/)
  })
  // docs/spec/video.md, 11, Slots: the one exception, in a video template
  it("a video template may leave a named slot for the user's material", () => {
    const t = tpl('')
    Object.assign(t.pages[0]!.elements[0]!, { slot: 'video', name: 'Product clip' })
    const video = { ...t, id: 'video-asset-test', category: 'video', width: 1920, height: 1080 }
    const errs = validateTemplate(video, 'video-asset-test.json', cat).join()
    expect(errs).not.toMatch(/empty picture frame|slot/)
    delete (t.pages[0]!.elements[0] as { name?: string }).name
    expect(validateTemplate(video, 'video-asset-test.json', cat).join()).toMatch(
      /slot needs a name/,
    )
  })
  it('a slot outside a video template fails validation', () => {
    const t = tpl('')
    Object.assign(t.pages[0]!.elements[0]!, { slot: 'picture', name: 'Your photo' })
    expect(validateTemplate(t, 'poster-asset-test.json', cat).join()).toMatch(
      /slot .*video template/,
    )
    // a design may hold one; a slot holds no picture and has a known kind
    const doc = { schema: 6, name: 'Mine', width: t.width, height: t.height, pages: t.pages }
    expect(validateDocument(doc, cat).errors.join()).not.toMatch(/slot/)
    Object.assign(t.pages[0]!.elements[0]!, { slot: 'clip' })
    expect(validateDocument(doc, cat).errors.join()).toMatch(/slot must be/)
  })
  it('a video template may hold a named sample slot', () => {
    const t = tpl('data:image/png;base64,AA')
    Object.assign(t.pages[0]!.elements[0]!, { slot: 'video', name: 'Product clip' })
    const video = { ...t, id: 'video-asset-test', category: 'video', width: 1920, height: 1080 }
    expect(validateTemplate(video, 'video-asset-test.json', cat).join()).not.toMatch(/slot/)
    delete (t.pages[0]!.elements[0] as { name?: string }).name
    expect(validateTemplate(video, 'video-asset-test.json', cat).join()).toMatch(
      /slot needs a name/,
    )
    expect(validateTemplate(t, 'poster-asset-test.json', cat).join()).toMatch(
      /slot .*video template/,
    )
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

describe('embedded pictures (IMAGES.md, Embedded pictures)', () => {
  const big = `data:image/png;base64,${'A'.repeat(9000)}`
  const errs = (t: unknown) => validateTemplate(t, 'poster-asset-test.json', cat).join(' | ')
  const shape = (fillImage: unknown) => ({
    id: 's1',
    type: 'shape',
    deco: 'ground',
    shapeId: 'rect',
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    rotation: 0,
    opacity: 1,
    fill: '#000000',
    stroke: '#000000',
    strokeWidth: 0,
    fillImage,
  })
  const withPage = (over: Record<string, unknown>, els: unknown[] = []) => {
    const t = tpl('data:image/png;base64,AA')
    t.pages[0] = { ...t.pages[0], ...over, elements: [...t.pages[0].elements, ...els] } as never
    return t
  }
  it('rejects an embedded data-URL picture of 8 KB or more in an image, a background or a fill', () => {
    expect(errs(tpl(big))).toMatch(/image: embedded picture of 9022 characters/)
    expect(errs(withPage({ backgroundImage: { src: big, mode: 'stretch' } }))).toMatch(
      /background: embedded picture/,
    )
    expect(
      errs(withPage({}, [shape({ src: big, mode: 'tile', tile: { width: 8, height: 8 } })])),
    ).toMatch(/"s1" fill: embedded picture/)
  })
  it('allows a small inline icon or tile', () => {
    const icon = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><circle cx="4" cy="4" r="3"/></svg>')}`
    expect(errs(tpl(icon))).toBe('')
    expect(
      errs(
        withPage({
          backgroundImage: {
            src: 'data:image/png;base64,AA',
            mode: 'tile',
            tile: { width: 8, height: 8 },
          },
        }),
      ),
    ).toBe('')
  })
  it('a background or fill picture may be a shipped picture, checked like an image', () => {
    const [name] = Object.keys(cat.ASSETS.manifest)
    expect(errs(withPage({ backgroundImage: { src: `asset:${name}`, mode: 'stretch' } }))).toBe('')
    expect(errs(withPage({}, [shape({ src: `asset:${name}`, mode: 'stretch' })]))).toBe('')
    expect(
      errs(withPage({ backgroundImage: { src: 'asset:gone.webp', mode: 'stretch' } })),
    ).toMatch(/background: asset "gone.webp": missing file/)
  })
})

describe('pages, links and animations', () => {
  const text = (over: Record<string, unknown> = {}) => ({
    id: 't1',
    type: 'text',
    x: 10,
    y: 10,
    width: 300,
    height: 40,
    rotation: 0,
    opacity: 1,
    text: 'Hi',
    role: 'label',
    fontFamily: 'Inter',
    fontSize: 20,
    fontWeight: 400,
    italic: false,
    underline: false,
    strike: false,
    align: 'left',
    lineHeight: 1.2,
    letterSpacing: 0,
    color: '#000000',
    ...over,
  })
  const site = (els: unknown[], pageOver: Record<string, unknown> = {}) => ({
    ...tpl(''),
    pages: [
      {
        id: 'home',
        name: 'Home',
        height: 3000,
        background: '#ffffff',
        elements: [text(), ...els],
        ...pageOver,
      },
      {
        id: 'about',
        name: 'About',
        background: '#ffffff',
        elements: [text({ id: 'a1' }), text({ id: 'a2' })],
      },
    ],
  })
  const errs = (t: unknown) => validateTemplate(t, 'poster-asset-test.json', cat).join(' | ')
  it('accepts page height/name/transition, links and animations', () => {
    expect(
      errs(
        site(
          [
            text({
              id: 't2',
              link: { page: 'about' },
              animation: { effect: 'fly-up', duration: 600, delay: 0, trigger: 'auto', order: 1 },
            }),
          ],
          { transition: { effect: 'fade', duration: 500 } },
        ),
      ),
    ).toBe('')
    expect(errs(site([text({ id: 't2', link: { url: 'https://example.com' } })]))).toBe('')
  })
  it('a template may use any page transition the editor plays, Morph included', () => {
    for (const effect of [
      'fade',
      'push',
      'zoom',
      'wipe',
      'split',
      'circle',
      'cover',
      'uncover',
      'dissolve',
      'random',
      'morph',
    ])
      expect(
        errs(site([text({ id: 't2' })], { transition: { effect, duration: 600 } })),
        effect,
      ).toBe('')
  })
  it('a template may use every animation effect the editor plays', () => {
    const fx = (effect: string, more: Record<string, unknown> = {}) => ({
      effect,
      duration: 600,
      delay: 0,
      trigger: 'click',
      order: 1,
      ...more,
    })
    expect(
      errs(
        site([
          text({
            id: 't2',
            animation: fx('fly-up'),
            animations: [
              fx('spin'),
              fx('shrink-turn'),
              fx('disappear', { duration: 1 }),
              fx('path', { path: 'M0 0 L240 0' }),
            ],
          }),
        ]),
      ),
    ).toBe('')
    expect(errs(site([text({ id: 't2', animation: fx('path') })]))).toMatch(/animation/)
  })
  it('checks element bounds against the page height of long pages', () => {
    expect(errs(site([text({ id: 't2', y: 2800 })]))).toBe('')
  })
  it('rejects broken links, unsafe urls and bad animation values', () => {
    expect(errs(site([text({ id: 't2', link: { page: 'nope' } })]))).toMatch(/link/)
    expect(errs(site([text({ id: 't2', link: { url: 'javascript:alert(1)' } })]))).toMatch(/link/)
    expect(
      errs(
        site([
          text({
            id: 't2',
            animation: { effect: 'implode', duration: 600, delay: 0, trigger: 'auto', order: 1 },
          }),
        ]),
      ),
    ).toMatch(/animation/)
    // the effects after the first are checked too
    expect(
      errs(
        site([
          text({
            id: 't2',
            animations: [
              { effect: 'fade', duration: 600, delay: 0, trigger: 'sometimes', order: 1 },
            ],
          }),
        ]),
      ),
    ).toMatch(/animation/)
    expect(errs(site([], { height: 50 }))).toMatch(/height/)
    expect(errs(site([], { transition: { effect: 'no-such-transition', duration: 500 } }))).toMatch(
      /transition/,
    )
  })
})

describe('palette rule (AUTHORING.md, Restylable templates rule 4)', () => {
  it('names the fill, stroke and text colours the palette does not list', () => {
    const t = tpl('')
    t.pages[0].elements.push({
      ...img(''),
      id: 's1',
      type: 'shape',
      role: undefined,
      fill: '#ff0000',
      stroke: '#00ff0080',
    } as never)
    const errors = validateTemplate(t, 'poster-asset-test.json', cat)
    expect(errors.filter((e) => /palette/.test(e))).toEqual([
      'palette misses 2 colour(s) its fills, strokes or text use: #ff0000, #00ff00 (node tools/complete-palettes.mjs)',
    ])
  })
})

// IMAGES.md, No empty frames: every frame holds a picture, so no text may still ask the
// maker to add or replace photos or call the frames empty (2026-11-13)
describe('texts about photos to add (IMAGES.md, No empty frames)', () => {
  const withText = (text: string, role = 'caption') => {
    const t = tpl('asset:none.webp')
    t.pages[0].elements.push({
      ...img(''),
      id: 't1',
      type: 'text',
      role,
      text,
      fontFamily: 'Inter',
      fontSize: 24,
      fontWeight: 400,
      italic: false,
      underline: false,
      strike: false,
      align: 'left',
      lineHeight: 1.2,
      letterSpacing: 0,
      color: '#000000',
    } as never)
    return validateTemplate(t, 'poster-asset-test.json', cat).filter((e) => /photos to add/.test(e))
  }
  it('a template text that asks the maker to add or replace photos fails validation', () => {
    for (const text of [
      'Replace these frames with portraits of your exhibition team.',
      'Add approved staff portraits.',
      'Two independent empty adult-role photo placeholders',
      '请将这些相框换成团队的照片。',
      '写真枠は、実際の担当者の写真に差し替えられます',
      '가상 진행자 · 사진은 교체해 주세요',
      'Três molduras vazias para fotografias do utilizador.',
    ])
      expect(withText(text), text).toHaveLength(1)
  })
  it('page content about photos and an app button to add one pass', () => {
    for (const text of [
      'Share your photos: #BabyOkaforReveal',
      'Drop in to see the photographs and join the evening conversation.',
      'A picture frame, a drawer handle or a small wooden toy.',
      'Bring a clean empty tin or a label photo.',
      'お店の名前や写真を入れてもよいですか？',
    ])
      expect(withText(text), text).toEqual([])
    expect(withText('Add permitted images', 'cta')).toEqual([])
  })
})
