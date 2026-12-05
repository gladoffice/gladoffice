// SPDX-License-Identifier: MIT
// Design templates from video templates (docs/spec/template-semantics.md, Design templates from
// video templates).
import { describe, expect, test } from 'vitest'
import {
  convertTemplate,
  convertTranslation,
  likelyDuplicates,
  newId,
  similarity,
} from './video-to-design-core.mjs'

const text = (id, extra = {}) => ({
  id,
  type: 'text',
  role: 'title',
  x: 90,
  y: 300,
  width: 900,
  height: 200,
  rotation: 0,
  opacity: 1,
  text: `Sunday market ${id}`,
  fontFamily: 'Inter',
  fontSize: 96,
  fontWeight: 700,
  italic: false,
  underline: false,
  strike: false,
  align: 'left',
  lineHeight: 1.1,
  letterSpacing: 0,
  color: '#111111',
  ...extra,
})
const shape = (id, extra = {}) => ({
  id,
  type: 'shape',
  deco: 'accent',
  x: 0,
  y: 0,
  width: 300,
  height: 300,
  rotation: 0,
  opacity: 1,
  shapeId: 'rect',
  fill: '#ff5500',
  strokeWidth: 6,
  ...extra,
})
const rise = (order, delay = 0) => ({
  effect: 'rise',
  duration: 600,
  delay,
  trigger: 'auto',
  order,
})

const video = (category, id, pages, extra = {}) => ({
  id,
  created: '2026-09-07T08:35:46Z',
  name: 'Sunday Market Reel',
  category,
  author: 'GPT 6 Astra xhigh',
  tags: [category, 'market', 'food', 'video', 'weekend'],
  styles: ['swiss'],
  looks: [],
  uses: [],
  width: category === 'video' ? 1920 : 1080,
  height: category === 'video' ? 1080 : 1920,
  palette: ['#111111', '#ff5500'],
  description: 'A market morning in three beats.',
  i18n: {
    zh: {
      name: '周日市集',
      tags: ['竖屏视频', '市集', '美食', '视频', '周末'],
      description: '市集。',
    },
    fr: {
      name: 'Marché',
      tags: ['vidéo', 'marché', 'cuisine', 'vidéo courte', 'week-end'],
      description: 'Un marché.',
    },
  },
  motion: { family: 'swiss' },
  pages,
  ...extra,
})

const page = (elements, extra = {}) => ({
  id: 'p1',
  background: '#ffffff',
  advanceAfter: 4000,
  transition: { effect: 'fade', duration: 400 },
  camera: { move: 'push-in' },
  notes: 'breath 2000-3000',
  elements,
  ...extra,
})

describe('video to design', () => {
  test('a vertical video becomes a Vertical Post with a from link and no video motion', () => {
    const src = video(
      'mobile-video',
      'mobile-video-sunday-market-g1',
      [page([shape('bg', { animation: rise(0), depth: 2 }), text('t1', { animation: rise(1) })])],
      {
        audio: [
          { id: 'm', track: 'music', src: '', piece: 'x', name: 'x', start: 0, duration: 4000 },
        ],
        captions: { cues: [{ id: 'c1', start: 0, end: 1000, text: 'Hi' }] },
        film: { grain: 0.1 },
      },
    )
    const { template } = convertTemplate(src)
    expect(template.id).toBe('vertical-post-sunday-market-g1')
    expect(Object.keys(template).slice(0, 3)).toEqual(['id', 'from', 'created'])
    expect(template.from).toBe('mobile-video-sunday-market-g1')
    expect(template.category).toBe('vertical-post')
    expect([template.width, template.height]).toEqual([1080, 1920])
    expect(template.created).toBe(src.created)
    expect(template.author).toBe(src.author)
    for (const key of ['audio', 'captions', 'film']) expect(template).not.toHaveProperty(key)
    // the motion family stays (the Design editor's auto-animate reads it)
    expect(template.motion).toEqual({ family: 'swiss' })
    const p = template.pages[0]
    for (const key of ['advanceAfter', 'transition', 'camera', 'notes'])
      expect(p).not.toHaveProperty(key)
    for (const el of p.elements) {
      for (const key of ['animations', 'time', 'depth', 'camera'])
        expect(el).not.toHaveProperty(key)
    }
    expect(p.elements.map((e) => e.id)).toEqual(['bg', 't1'])
    expect(p.elements.map((e) => e.animation)).toEqual([
      { effect: 'rise', duration: 600, delay: 0, trigger: 'auto', order: 0 },
      { effect: 'rise', duration: 600, delay: 80, trigger: 'auto', order: 1 },
    ])
    // the source is never changed
    expect(src.pages[0].elements[1].animation).toBeDefined()
    // a story converts the same way
    const story = convertTemplate(
      video('social-story', 'story-sunday-market-g2', [page([text('t1'), shape('bg')])]),
    )
    expect(story.template.id).toBe('vertical-post-sunday-market-g2')
  })

  test('a landscape video becomes a YouTube Thumbnail scaled by two thirds', () => {
    const src = video('video', 'video-sunday-market-g3', [
      page([
        shape('bar', { x: 300, y: 150, width: 600, height: 90 }),
        text('t1', { x: 120, y: 540, fontSize: 96 }),
      ]),
    ])
    const { template, report } = convertTemplate(src)
    expect(template.id).toBe('youtube-sunday-market-g3')
    expect(template.category).toBe('youtube-thumbnail')
    expect([template.width, template.height]).toEqual([1280, 720])
    const [bar, title] = template.pages[0].elements
    expect([bar.x, bar.y, bar.width, bar.height, bar.strokeWidth]).toEqual([200, 100, 400, 60, 4])
    expect([title.x, title.y, title.fontSize]).toEqual([80, 360, 64])
    expect(report.scale).toBeCloseTo(2 / 3)
    // a reading text that ends up below 14 px is reported
    const small = convertTemplate(
      video('video', 'video-small-g4', [
        page([text('t1'), text('fine', { fontSize: 18, role: 'body' })]),
      ]),
    )
    expect(small.report.small).toEqual([{ page: 'p1', id: 'fine', fontSize: 12 }])
  })

  test('entrances become staggered Design presets', () => {
    const fx = (effect, order, extra = {}) => ({
      effect,
      duration: 900,
      delay: 0,
      trigger: 'auto',
      order,
      params: { x: 1 },
      easing: 'overshoot',
      ...extra,
    })
    const src = video('mobile-video', 'mobile-video-fx-g13', [
      page([
        shape('stamp', { animation: fx('stamp', 3) }),
        shape('brush', { animation: fx('brush-reveal', 2) }),
        text('title', { animation: fx('text-rise', 0, { split: 'word' }) }),
        shape('photo', { animation: fx('focus-in', 1) }),
        shape('floaty', { animation: fx('float', 4, { trigger: 'loop' }) }),
        shape('beat', { animation: fx('heartbeat', 5) }),
        shape('still'),
      ]),
    ])
    const els = convertTemplate(src).template.pages[0].elements
    const byId = Object.fromEntries(els.map((e) => [e.id, e.animation]))
    // in the order the source started them, 80 ms apart
    expect(byId.title).toEqual({
      effect: 'rise',
      duration: 600,
      delay: 0,
      trigger: 'auto',
      order: 0,
    })
    expect(byId.photo).toEqual({
      effect: 'fade',
      duration: 500,
      delay: 80,
      trigger: 'auto',
      order: 1,
    })
    expect(byId.brush).toEqual({
      effect: 'wipe',
      duration: 600,
      delay: 80,
      trigger: 'auto',
      order: 2,
    })
    expect(byId.stamp).toEqual({
      effect: 'scale-in',
      duration: 500,
      delay: 80,
      trigger: 'auto',
      order: 3,
    })
    // a loop and an emphasis only make sense in a video; a still element stays still
    for (const id of ['floaty', 'beat', 'still']) expect(byId[id]).toBeUndefined()
    // a long page staggers tighter: the whole stagger stays within 1,800 ms
    const many = Array.from({ length: 31 }, (_, i) => text(`t${i}`, { animation: rise(i) }))
    const tight = convertTemplate(video('video', 'video-many-g14', [page(many)])).template
    const delays = tight.pages[0].elements.map((e) => e.animation.delay)
    expect(delays[1]).toBe(60)
    expect(delays.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(1800)
  })

  test('a page with fewer than 2 elements is dropped', () => {
    const src = video('mobile-video', 'mobile-video-pages-g15', [
      page([text('t1'), shape('bg')]),
      page([text('lonely')], { id: 'p2' }),
      page([text('t3'), shape('bg3')], { id: 'p3' }),
    ])
    const { template, report } = convertTemplate(src)
    expect(template.pages.map((p) => p.id)).toEqual(['p1', 'p3'])
    expect(report.droppedPages).toEqual(['p2'])
  })

  test('an empty first page is dropped and the rest kept', () => {
    const lonely = video('mobile-video', 'mobile-video-lonely-g16', [
      page([text('t1')]),
      page([text('t2'), shape('bg')], { id: 'p2' }),
    ])
    const kept = convertTemplate(lonely)
    expect(kept.template.pages.map((p) => p.id)).toEqual(['p2'])
    expect(kept.report.droppedPages).toEqual(['p1'])
    // a left-out element that covered 40 % of a page or more makes it a page to drop
    const big = video('video', 'video-3d-g17', [
      page([
        { ...shape('street', { width: 1920, height: 1080 }), type: 'model3d' },
        text('t1'),
        text('t2'),
        shape('bg'),
      ]),
      page([text('t3'), shape('bg3')], { id: 'p2' }),
    ])
    expect(convertTemplate(big).template.pages.map((p) => p.id)).toEqual(['p2'])
  })

  test('a template without a good page or an asset pack is skipped', () => {
    const empty = video('mobile-video', 'mobile-video-empty-g19', [
      page([text('t1')]),
      page([text('t2')], { id: 'p2' }),
    ])
    expect(convertTemplate(empty).skip).toMatch(/no good page/)
    const pack = video(
      'video',
      'video-lower-third-pack-bold-g18',
      [page([text('t1'), shape('bg')])],
      {
        name: 'Lower Third Pack Bold',
      },
    )
    expect(convertTemplate(pack).skip).toMatch(/asset pack/)
    expect(convertTemplate(pack).template).toBeUndefined()
  })

  test('a 16:9 video with 2 or more good pages becomes a Presentation with deck page roles and plain transitions', () => {
    const pages = [
      page([text('t1', { animation: rise(0) }), shape('bg')], { role: 'other' }),
      page([text('t2'), shape('bg')], { id: 'p2', role: 'stats' }),
      page([text('t3'), shape('bg')], { id: 'p3', transition: undefined }),
      page([text('t4'), shape('bg')], { id: 'p4' }),
    ]
    const { template, report } = convertTemplate(video('video', 'video-heating-g20', pages))
    expect(template.id).toBe('presentation-heating-g20')
    expect(template.category).toBe('presentation')
    expect([template.width, template.height]).toEqual([1920, 1080])
    expect(template.tags[0]).toBe('presentation')
    expect(template.pages.map((p) => p.role)).toEqual(['title', 'stats', 'content', 'closing'])
    expect(template.pages.map((p) => p.transition)).toEqual([
      { effect: 'fade', duration: 600 },
      { effect: 'fade', duration: 600 },
      undefined,
      { effect: 'fade', duration: 600 },
    ])
    for (const p of template.pages) expect(p).not.toHaveProperty('notes')
    expect(template.pages[0].elements[0].animation).toEqual({
      effect: 'rise',
      duration: 600,
      delay: 0,
      trigger: 'auto',
      order: 0,
    })
    expect(report.scale).toBe(1)
    // two good pages are enough, whatever the content
    const two = video('video', 'video-promo-g21', [
      page([text('t1'), shape('bg')]),
      page([text('t2'), shape('bg')], { id: 'p2' }),
    ])
    expect(convertTemplate(two).template.category).toBe('presentation')
  })

  test('a 16:9 video with one good page is a single-page YouTube Thumbnail', () => {
    // two pages, one of them left without content
    const src = video('video', 'video-hero-g22', [
      page([text('t1'), shape('bg')]),
      page([text('t2')], { id: 'p2' }),
    ])
    const { template, report } = convertTemplate(src)
    expect(template.category).toBe('youtube-thumbnail')
    expect(template.pages.map((p) => p.id)).toEqual(['p1'])
    expect(report.droppedPages).toEqual(['p2'])
    // 9:16 never becomes slides
    const tall = video('mobile-video', 'mobile-video-steps-g24', [
      page([text('t1'), shape('bg')]),
      page([text('t2'), shape('bg')], { id: 'p2' }),
      page([text('t3'), shape('bg')], { id: 'p3' }),
    ])
    expect(convertTemplate(tall).template.category).toBe('vertical-post')
  })

  test('a video that is not 16:9 never becomes a Presentation: it goes to the category its size fits', () => {
    const pages = () => [
      page([text('t1', { animation: rise(0) }), shape('bg')]),
      page([text('t2'), shape('bg')], { id: 'p2' }),
    ]
    const shaped = (id, width, height) =>
      convertTemplate(video('video', id, pages(), { width, height }))
    // square and 4:5 go to Social Post, 9:16 to Vertical Post, each at its own size
    for (const [id, width, height] of [
      ['video-square-g30', 1080, 1080],
      ['video-portrait-g31', 1080, 1350],
    ]) {
      const { template } = shaped(id, width, height)
      expect(template.category, id).toBe('social-post')
      expect(template.id).toBe(id.replace('video-', 'social-post-'))
      expect(template.tags[0]).toBe('social-post')
      expect([template.width, template.height]).toEqual([width, height])
      // a deck's page roles and fades are for a Presentation only
      for (const p of template.pages) {
        expect(p).not.toHaveProperty('role')
        expect(p).not.toHaveProperty('transition')
      }
    }
    const tall = shaped('video-story-g32', 1080, 1920).template
    expect([tall.id, tall.category]).toEqual(['vertical-post-story-g32', 'vertical-post'])
    expect([tall.width, tall.height]).toEqual([1080, 1920])
    expect(tall.pages).toHaveLength(2)
    // a role the source page carries is a content role and stays; none is added
    const roles = convertTemplate(
      video(
        'video',
        'video-roles-g36',
        [
          page([text('t1'), shape('bg')], { role: 'stats' }),
          page([text('t2'), shape('bg')], { id: 'p2' }),
        ],
        { width: 1080, height: 1080 },
      ),
    ).template
    expect(roles.pages.map((p) => p.role)).toEqual(['stats', undefined])
    // one good page is still a design, not a YouTube Thumbnail scaled to 16:9
    const one = convertTemplate(
      video('video', 'video-one-g33', [page([text('t1'), shape('bg')])], {
        width: 1080,
        height: 1080,
      }),
    )
    expect(one.template.category).toBe('social-post')
    expect([one.template.width, one.template.height]).toEqual([1080, 1080])
  })

  test('a video of a size no Design category fits is skipped with the reason', () => {
    const pages = [page([text('t1'), shape('bg')]), page([text('t2'), shape('bg')], { id: 'p2' })]
    // 4:3 and 21:9 have no category yet
    for (const [width, height] of [
      [1440, 1080],
      [2560, 1080],
    ]) {
      const { skip, template } = convertTemplate(
        video('video', 'video-odd-g34', pages, { width, height }),
      )
      expect(template).toBeUndefined()
      expect(skip).toContain(`${width}×${height}`)
    }
    // a page's own height is the page's height: two 1920-tall pages are not 16:9 slides
    const tallPages = convertTemplate(
      video('video', 'video-tall-g37', [
        page([text('t1'), shape('bg')], { height: 1920 }),
        page([text('t2'), shape('bg')], { id: 'p2', height: 1920 }),
      ]),
    )
    expect(tallPages.template).toBeUndefined()
    expect(tallPages.skip).toMatch(/page "p1".*1920×1920.*presentation/)
    // the size is judged before the id: a taken id never turns it into an error
    const taken = convertTemplate(
      video('video', 'video-big-g38', pages, { width: 3840, height: 2160 }),
      { exists: () => true },
    )
    expect(taken.skip).toContain('3840×2160')
    // a 16:9 size a Presentation does not allow (the validator's Sizes by category)
    const big = convertTemplate(
      video('video', 'video-big-g35', pages, { width: 3840, height: 2160 }),
    )
    expect(big.template).toBeUndefined()
    expect(big.skip).toMatch(/3840×2160.*presentation/)
  })

  test('an element outside its time at the moment is left out', () => {
    const src = video('mobile-video', 'mobile-video-times-g5', [
      page([
        text('early', { time: { start: 0, end: 1200 } }),
        text('late', { time: { start: 1500 }, animation: rise(0) }),
        text('always', { animation: rise(1, 200) }),
      ]),
    ])
    const { template, report } = convertTemplate(src)
    expect(template.pages[0].elements.map((e) => e.id)).toEqual(['late', 'always'])
    expect(report.pages[0].dropped).toEqual(['early'])
    expect(report.pages[0].moment).toBeGreaterThanOrEqual(1500)
  })

  test('an element after its exit is left out', () => {
    const src = video('mobile-video', 'mobile-video-exit-g6', [
      page([
        text('intro', {
          animation: rise(0),
          animations: [
            { effect: 'fade-out', duration: 300, delay: 600, trigger: 'auto', order: 1 },
          ],
        }),
        text('main', { animation: { ...rise(2), delay: 1200 } }),
        shape('bg'),
      ]),
    ])
    const { template } = convertTemplate(src)
    expect(template.pages[0].elements.map((e) => e.id)).toEqual(['main', 'bg'])
  })

  test('a burst that leaves before the last second is left out, an outro exit is not', () => {
    const fadeOut = (delay) => [
      { effect: 'fade-out', duration: 300, delay, trigger: 'auto', order: 5 },
    ]
    const src = video('mobile-video', 'mobile-video-burst-g12', [
      page([
        text('main', { animation: rise(0) }),
        shape('spark', { time: { start: 200, end: 1800 } }),
        text('outro', { animation: rise(1), animations: fadeOut(3200) }),
      ]),
    ])
    const { template, report } = convertTemplate(src)
    expect(template.pages[0].elements.map((e) => e.id)).toEqual(['main', 'outro'])
    expect(report.pages[0].moment).toBe(1800)
    expect(report.pages[0].dropped).toEqual(['spark'])
  })

  test('the name, description and tags read as a design', () => {
    const { template, report } = convertTemplate(
      video('mobile-video', 'mobile-video-tags-g7', [page([text('t1'), shape('bg')])], {
        name: 'Sunday Market Intro',
        description: 'An animated Intro sequence: market shots, a second frame and three scenes.',
      }),
    )
    expect(template.name).toBe('Sunday Market')
    expect(template.description).toBe(
      'An animated Opening layout: market photos, a second panel and three pages.',
    )
    expect(template.tags).toEqual(['vertical-post', 'market', 'food', 'weekend'])
    // the first i18n tag was the category's (the lists are aligned): dropped
    expect(template.i18n.zh.tags).toEqual(['市集', '美食', '视频', '周末'])
    expect(template.i18n.fr.tags).toEqual(['marché', 'cuisine', 'vidéo courte', 'week-end'])
    expect(report.motionWords).toEqual(['description: animated'])
    // a name that is only its video word keeps it
    const short = convertTemplate(
      video('video', 'video-reel-g8', [page([text('t1'), shape('bg')])], { name: 'Reel' }),
    )
    expect(short.template.name).toBe('Reel')
  })

  test('translations follow the template, without left-out elements or captions', () => {
    const src = video('video', 'video-tr-g9', [
      page([
        text('early', { time: { start: 0, end: 900 } }),
        text('t1', { animation: rise(0, 1000) }),
        shape('bg'),
      ]),
    ])
    const { template, keep } = convertTemplate(src)
    const tr = {
      texts: { 'p1/early': 'tôt', 'p1/t1': 'marché' },
      fonts: { 'p1/early': 'Inter', 'p1/t1': 'Inter' },
      sizes: { 'p1/t1': 90 },
      captions: { c1: 'Salut' },
      source: { 'p1/early': 'aaaa', 'p1/t1': 'bbbb', 'cue:c1': 'cccc', name: 'dddd' },
    }
    expect(convertTranslation(tr, { keep, scale: 2 / 3 })).toEqual({
      texts: { 'p1/t1': 'marché' },
      fonts: { 'p1/t1': 'Inter' },
      sizes: { 'p1/t1': 60 },
      source: { 'p1/t1': 'bbbb', name: 'dddd' },
    })
    expect(template.pages[0].elements.map((e) => e.id)).toEqual(['t1', 'bg'])
  })

  test('an existing id is never overwritten', () => {
    const src = video('social-story', 'story-taken-g10', [page([text('t1'), shape('bg')])])
    expect(newId(src)).toBe('vertical-post-taken-g10')
    // an old id with the category's own id as its prefix, or no prefix at all
    expect(newId({ ...src, id: 'social-story-carnaval-tropical' })).toBe(
      'vertical-post-carnaval-tropical',
    )
    expect(newId({ ...src, id: 'busan-chuseok-gifts-astra150' })).toBe(
      'vertical-post-busan-chuseok-gifts-astra150',
    )
    expect(() =>
      convertTemplate(src, { exists: (id) => id === 'vertical-post-taken-g10' }),
    ).toThrow(/vertical-post-taken-g10 exists/)
    expect(() => convertTemplate({ ...src, category: 'poster' })).toThrow(/not a video template/)
  })

  test('similar on-canvas text is a likely duplicate', () => {
    const a = video('mobile-video', 'mobile-video-a-g11', [
      page([text('t1', { text: 'Fresh bread every Sunday morning at the harbour market' })]),
    ])
    const b = { ...a, id: 'social-post-b', category: 'social-post' }
    const c = {
      ...a,
      id: 'poster-c',
      category: 'poster',
      pages: [page([text('t1', { text: 'Quarterly results for the board' })])],
    }
    expect(similarity(a, b).text).toBe(1)
    expect(similarity(a, c).text).toBe(0)
    // words with combining marks stay whole, and numbers alone are no likeness
    const gu = (id, words) => ({ ...c, id, pages: [page([text('t1', { text: words })])] })
    expect(
      similarity(
        gu('g1', 'પતંગ ઊંચે 14 જાન્યુઆરી 2027 10:00'),
        gu('g2', 'திருமண அழைப்பு 14 2027 10:00'),
      ).text,
    ).toBe(0)
    const d = {
      ...c,
      id: 'flyer-d',
      category: 'flyer',
      pages: [
        page([
          text('t1', { text: 'Fresh bread at the harbour' }),
          { ...shape('pic'), type: 'image', src: 'asset:market.webp' },
        ]),
      ],
    }
    const withPicture = {
      ...a,
      pages: [
        page([
          ...a.pages[0].elements,
          { ...shape('pic'), type: 'image', src: 'asset:market.webp' },
        ]),
      ],
    }
    const found = likelyDuplicates(withPicture, [b, c, d])
    expect(found.map((f) => f.id)).toEqual(['social-post-b', 'flyer-d'])
  })
})
