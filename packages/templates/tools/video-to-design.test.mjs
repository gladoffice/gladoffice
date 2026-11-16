// SPDX-License-Identifier: MIT
// Static designs from video templates (docs/spec/template-semantics.md, Static designs from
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
  test('a vertical video becomes a Vertical Post with a from link and no motion', () => {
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
    for (const key of ['motion', 'audio', 'captions', 'film'])
      expect(template).not.toHaveProperty(key)
    const p = template.pages[0]
    for (const key of ['advanceAfter', 'transition', 'camera', 'notes'])
      expect(p).not.toHaveProperty(key)
    for (const el of p.elements) {
      for (const key of ['animation', 'animations', 'time', 'depth', 'camera'])
        expect(el).not.toHaveProperty(key)
    }
    expect(p.elements.map((e) => e.id)).toEqual(['bg', 't1'])
    // the source is never changed
    expect(src.pages[0].elements[1].animation).toBeDefined()
    // a story converts the same way
    const story = convertTemplate(
      video('social-story', 'story-sunday-market-g2', [page([text('t1')])]),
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
      ]),
    ])
    const { template } = convertTemplate(src)
    expect(template.pages[0].elements.map((e) => e.id)).toEqual(['main'])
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

  test('the name and tags read as a static design', () => {
    const { template, report } = convertTemplate(
      video('mobile-video', 'mobile-video-tags-g7', [page([text('t1')])], {
        description: 'An animated sequence of market stalls.',
      }),
    )
    expect(template.name).toBe('Sunday Market')
    expect(template.tags).toEqual(['vertical-post', 'market', 'food', 'weekend'])
    // the first i18n tag was the category's (the lists are aligned): dropped
    expect(template.i18n.zh.tags).toEqual(['市集', '美食', '视频', '周末'])
    expect(template.i18n.fr.tags).toEqual(['marché', 'cuisine', 'vidéo courte', 'week-end'])
    expect(report.motionWords).toEqual(['description: animated, sequence'])
    // a name that is only its video word keeps it
    const short = convertTemplate(
      video('video', 'video-reel-g8', [page([text('t1')])], { name: 'Reel' }),
    )
    expect(short.template.name).toBe('Reel')
  })

  test('translations follow the template, without left-out elements or captions', () => {
    const src = video('video', 'video-tr-g9', [
      page([
        text('early', { time: { start: 0, end: 900 } }),
        text('t1', { animation: rise(0, 1000) }),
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
    expect(template.pages[0].elements.map((e) => e.id)).toEqual(['t1'])
  })

  test('an existing id is never overwritten', () => {
    const src = video('social-story', 'story-taken-g10', [page([text('t1')])])
    expect(newId(src)).toBe('vertical-post-taken-g10')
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
