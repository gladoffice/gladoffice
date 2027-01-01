// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The HyperFrames export (docs/spec/video.md, 5, Export).
import { describe, expect, it } from 'vitest'
import { unzipSync, strFromU8 } from 'fflate'
import type { ArtboardDocument, CanvasElement, ElementAnimation, Page } from '../../types'
import type { AudioClip } from '../../types-video'
import {
  createDocument,
  createImage,
  createPage,
  createShape,
  createText,
} from '../../utils/factory'
import { createMedia } from '../../media/media'
import type { SegmentPlan } from '../../animation/pieces'
import { loadPresetPlayer } from '../../animation/preset-player'
import { registerArtboardCapabilities } from '../../host/capabilities'
import { renderPageMarkup } from '../html/render'
import { keyframesParam } from '../../animation/effects/keyframes'
import { writeComposition, zipComposition } from './write'

const fx = (over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'fade',
  duration: 1000,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})
const page = (elements: CanvasElement[], extra: Partial<Page> = {}): Page => ({
  ...createPage(),
  elements,
  ...extra,
})
const video = (pages: Page[], extra: Partial<ArtboardDocument> = {}): ArtboardDocument => ({
  ...createDocument({ width: 1920, height: 1080, name: 'Clip' }),
  kind: 'video',
  pages,
  ...extra,
})
const write = (doc: ArtboardDocument) =>
  writeComposition(doc, {
    scene: (i, fileFor) => renderPageMarkup(doc, i, () => null, fileFor),
  })
const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html')
const WAV = `data:audio/wav;base64,${btoa('RIFF....WAVEfmt ')}`

describe('the HyperFrames export', () => {
  it('a two-scene video exports a composition with root size and duration and a clip per scene', () => {
    const doc = video([
      page([createShape({ id: 'a' } as never)], { advanceAfter: 3000 }),
      page([createText({ text: 'Two' })], {
        advanceAfter: 4000,
        transition: { effect: 'fade', duration: 500 },
      }),
    ])
    const c = write(doc)
    const d = parse(c.html)
    const root = d.querySelector('[data-composition-id="gladoffice"]')!
    expect(root.getAttribute('data-width')).toBe('1920')
    expect(root.getAttribute('data-height')).toBe('1080')
    expect(root.getAttribute('data-start')).toBe('0')
    expect(root.getAttribute('data-duration')).toBe('7')
    expect(root.hasAttribute('data-no-timeline')).toBe(true)
    const scenes = [...d.querySelectorAll('.scene')]
    expect(scenes.map((s) => s.getAttribute('data-start'))).toEqual(['0', '3'])
    // the first scene stays under the second's transition
    expect(scenes.map((s) => s.getAttribute('data-duration'))).toEqual(['3.5', '4'])
    expect(scenes.every((s) => s.classList.contains('clip'))).toBe(true)
    expect(scenes.map((s) => (s as HTMLElement).style.zIndex)).toEqual(['1', '2'])
    expect(scenes[1]!.textContent).toContain('Two')
    // the transition plays as keyframes on the incoming scene
    expect(c.html).toMatch(/#scene-2\{animation:hf2-in 500ms linear 0ms 1 both/)
  })

  it("an element's time becomes a nested clip", () => {
    const shape = { ...createShape(), id: 'timed', time: { start: 1000, end: 2500 } }
    const c = write(video([page([shape], { advanceAfter: 4000 })]))
    const d = parse(c.html)
    const node = [...d.querySelectorAll('[data-el-id]')].find(
      (n) => n.getAttribute('data-el-id') === 'timed',
    )!
    const clip = node.parentElement!
    expect(clip.classList.contains('clip')).toBe(true)
    expect(clip.getAttribute('data-start')).toBe('1')
    expect(clip.getAttribute('data-duration')).toBe('1.5')
    expect(clip.closest('.scene')!.id).toBe('scene-1')
  })

  it("an element's time is its clip whatever its effects (no entrance)", () => {
    const shape = {
      ...createShape(),
      id: 'timed',
      time: { start: 2000 },
      animations: [
        fx({ effect: 'path', path: 'M0 0 L100 0', duration: 800 }),
        fx({ effect: 'fade-out', duration: 400, order: 1 }),
      ],
    }
    const d = parse(write(video([page([shape], { advanceAfter: 4000 })])).html)
    const node = [...d.querySelectorAll('[data-el-id]')].find(
      (n) => n.getAttribute('data-el-id') === 'timed',
    )!
    // HyperFrames shows a clip only from its start
    const clip = node.parentElement!
    expect(clip.classList.contains('clip')).toBe(true)
    expect([clip.getAttribute('data-start'), clip.getAttribute('data-duration')]).toEqual([
      '2',
      '2',
    ])
  })

  it('motion is finite CSS keyframes local to its scene', () => {
    const doc = video([
      page([createText({ text: 'One' })], { advanceAfter: 2000 }),
      page(
        [
          {
            ...createShape(),
            id: 'mover',
            animation: fx({ effect: 'fly-up', duration: 600, delay: 400 }),
          },
          {
            ...createShape(),
            id: 'custom',
            animation: fx({
              effect: 'keyframes',
              params: {
                kf: keyframesParam([
                  { offset: 0, x: -100 },
                  { offset: 1, x: 0 },
                ]),
              },
            }),
          },
        ],
        { advanceAfter: 3000 },
      ),
    ])
    const { html } = write(doc)
    const rules = [...html.matchAll(/(#scene-\d) \[data-el-id="([^"]+)"\]\{animation:([^}]+)\}/g)]
    const mover = rules.find((r) => r[2] === 'mover')!
    expect(mover[1]).toBe('#scene-2')
    // as long as the scene, from the scene's start: never infinite
    expect(mover[3]).toMatch(/^hf2-\d+ 3000ms linear 0ms 1 both$/)
    expect(html).not.toMatch(/infinite/)
    // hidden until 400 ms (13.333 % of the scene), at rest from 1000 ms
    const name = mover[3]!.split(' ')[0]!
    const kf = new RegExp(`@keyframes ${name}\\{([^\\n]*)\\}`).exec(html)![1]!
    expect(kf).toMatch(/^0%\{opacity:0/)
    expect(kf).toMatch(/100%\{[^}]*translate:0px 0px/)
    expect(rules.some((r) => r[2] === 'custom')).toBe(true)
  })

  it('a music clip that ducks is named, as HyperFrames cannot carry it', () => {
    const music = { id: 'm', track: 'music', src: WAV, name: 'Theme', start: 0, duration: 6000 }
    const voice = { id: 'v', track: 'voice', src: WAV, name: 'Talk', start: 2000, duration: 1000 }
    const lossy = (audio: object[]) =>
      write(video([page([], { advanceAfter: 8000 })], { audio: audio as AudioClip[] })).lossy
    expect(lossy([music, voice])).toEqual([{ id: 'sound-1', name: 'Theme', what: 'duck' }])
    expect(lossy([{ ...music, duck: false }, voice])).toEqual([])
    expect(lossy([music])).toEqual([])
  })

  it('audio clips export with volume, media start and fades', () => {
    const doc = video([page([], { advanceAfter: 10000 })], {
      audio: [
        {
          id: 'm',
          track: 'music',
          src: WAV,
          name: 'Theme',
          start: 1500,
          duration: 6000,
          offset: 2000,
          volume: 0.5,
          fadeIn: 1000,
          fadeOut: 2000,
        },
        { id: 's', track: 'sfx', src: 'pop', name: 'Pop', start: 3000, duration: 400 },
      ],
    })
    const c = write(doc)
    const d = parse(c.html)
    const [music, pop] = [...d.querySelectorAll('audio')]
    expect(music!.getAttribute('data-start')).toBe('1.5')
    expect(music!.getAttribute('data-duration')).toBe('6')
    expect(music!.getAttribute('data-media-start')).toBe('2')
    expect(music!.getAttribute('data-volume')).toBe('0.5')
    expect(music!.getAttribute('data-fade-in')).toBe('1')
    expect(music!.getAttribute('data-fade-out')).toBe('2')
    expect(c.media.has(music!.getAttribute('src')!)).toBe(true)
    expect(pop!.getAttribute('src')).toBe('media/pop.wav')
    expect(c.media.get('media/pop.wav')!.length).toBeGreaterThan(44)
    // a deck's effect sound plays when its step starts
    const deck = {
      ...video([page([{ ...createShape(), animation: fx({ delay: 700, sound: 'chime' }) }])]),
      kind: 'deck' as const,
    }
    const chime = parse(write(deck).html).querySelector('audio')!
    expect(chime.getAttribute('data-start')).toBe('0.7')
  })

  it('the export holds no script and no remote URL', () => {
    const doc = video([
      page(
        [createText({ text: 'Hello' }), { ...createShape(), animation: fx({ effect: 'zoom' }) }],
        { advanceAfter: 2000 },
      ),
    ])
    const c = write(doc)
    expect(c.html).not.toMatch(/<script/i)
    expect(c.html).not.toMatch(/(src|href)="(https?:)?\/\//i)
    expect(c.html).not.toMatch(/url\(["']?(https?:)?\/\//i)
    const files = unzipSync(zipComposition(c))
    expect(Object.keys(files)).toContain('index.html')
    expect(strFromU8(files['index.html']!)).toBe(c.html)
  })

  it('what CSS cannot carry is listed', () => {
    const doc = video([
      page(
        [
          {
            ...createText({ text: 'Word by word' }),
            id: 'words',
            name: 'Headline',
            animation: fx({ effect: 'text-rise', split: 'word' }),
          },
          { ...createShape(), id: 'plain', animation: fx() },
        ],
        { advanceAfter: 3000 },
      ),
    ])
    const { lossy } = write(doc)
    expect(lossy.map((l) => l.name)).toEqual(['Headline'])
    expect(lossy[0]!.what).toBe('segments')
  })

  it('text played by letter or by word has keyframes for each of them', async () => {
    const doc = video([
      page(
        [
          {
            ...createText({
              // one word in two styles
              paragraphs: [
                { runs: [{ text: 'Up w' }, { text: 'e', fontWeight: 700 }, { text: ' go' }] },
              ],
              text: 'Up we go',
            }),
            id: 'words',
            animation: fx({ effect: 'pulse', duration: 500, delay: 1000, pptxPreset: 'emph:18:0' }),
          },
        ],
        { advanceAfter: 3000 },
      ),
    ])
    let seg: SegmentPlan
    registerArtboardCapabilities({
      pptxPlayer: async () => ({
        presetMotion: () => ({
          plays: () => true,
          holds: () => true,
          lasts: () => 1000,
          keyframes: () => [],
          runtime: () => ({ seg }),
        }),
      }),
    })
    await loadPresetPlayer(doc.pages)
    const lines = (plan: Partial<SegmentPlan>) => {
      seg = { by: 'grapheme', n: 6, st: 100, d: 500, ...plan }
      const { html, lossy } = write(doc)
      const spans = [...parse(html).querySelectorAll('[data-letter]')]
      const named = new Map<string, string>()
      for (const s of spans) {
        const key = s.getAttribute('data-letter')!
        named.set(key, (named.get(key) ?? '') + s.textContent)
        // each is played by keyframes of its own
        const rule = html.split(`[data-letter="${key}"]{animation:`)
        expect(rule).toHaveLength(2)
        expect(html).toContain(`@keyframes ${rule[1]!.split(' ')[0]}{`)
      }
      return { html, lossy, units: [...named.values()].map((t) => t.trim()) }
    }
    const looks = lines({
      i: true,
      kf: [
        { o: 0, fs: 1, ul: 0, fc: [0, 0, 0, 1] },
        { o: 1, fs: 1.5, ul: 1, fc: [255, 0, 0, 1] },
      ],
    })
    expect(looks.lossy).toEqual([])
    expect(looks.units).toEqual(['U', 'p', 'w', 'e', 'g', 'o'])
    expect(looks.html).toMatch(/100%\{[^}]*font-size:1.5em[^}]*text-decoration-line:underline/)
    const kf = [
      { o: 0, y: 0 },
      { o: 1, y: 9 },
    ]
    const words = lines({ by: 'word', n: 3, kf })
    expect(words.lossy).toEqual([])
    expect(words.units).toEqual(['Up', 'we', 'go'])
    expect(words.html).toMatch(/100%\{translate:0px 9px\}/)
    expect(lines({ kf, c: true }).lossy.map((l) => l.what)).toEqual(['segments'])
  })

  it('colour keyframes become CSS fill and color tracks', () => {
    const toggle = keyframesParam([
      { offset: 0, fillColor: '#3a3f4c' },
      { offset: 1, fillColor: '#ffb04a' },
    ])
    const anim = fx({ effect: 'keyframes', duration: 200, params: { kf: toggle } })
    const doc = video([
      page(
        [
          { ...createShape({ fill: '#3a3f4c' }), id: 'knob', animation: anim },
          { ...createText({ text: 'On', color: '#3a3f4c' }), id: 'label', animation: anim },
        ],
        { advanceAfter: 1000 },
      ),
    ])
    const c = write(doc)
    expect(c.lossy).toEqual([])
    const style = parse(c.html).querySelector('style')!.textContent!
    // the colour of the moment on the element, as the player mixes it (OKLab)
    expect(style).toContain('--glad-fill:rgba(58,63,76,1)')
    expect(style).toContain('--glad-fill:rgba(152,119,86,1)')
    expect(style).toContain('--glad-fill:rgba(255,176,74,1)')
    const rules = style.split('\n').filter((l) => l.includes('var(--glad-fill'))
    expect(rules).toHaveLength(3)
    // the rules find the nodes the player paints: the shape's path, the text's box (its fill
    // rule is for text drawn as SVG)
    const d = parse(c.html)
    const found = (id: string) =>
      rules
        .filter((r) => r.includes(`"${id}"`))
        .flatMap((r) => [...d.querySelectorAll(r.slice(0, r.indexOf('{')))])
    expect(found('knob').map((n) => n.localName)).toEqual(['path'])
    expect(found('label').map((n) => n.localName)).toEqual(['div'])
  })

  it('gradient stop colours are listed as left out', () => {
    const shape = {
      ...createShape({
        fill: {
          type: 'linear',
          angle: 90,
          stops: [
            { color: '#000000', offset: 0 },
            { color: '#ffffff', offset: 1 },
          ],
        },
      }),
      id: 'foil',
      name: 'Foil',
      animation: fx({
        effect: 'keyframes',
        duration: 400,
        params: { kf: keyframesParam([{ offset: 1, stopColors: ['#ff0000', '#0000ff'] }]) },
      }),
    }
    const { lossy } = write(video([page([shape], { advanceAfter: 1000 })]))
    expect(lossy).toEqual([{ id: 'foil', name: 'Foil', what: 'other' }])
  })

  it('the HyperFrames export writes a clip per cue and a VTT file', () => {
    const doc = video(
      [
        page([createShape()], { advanceAfter: 2000 }),
        page([createShape()], { advanceAfter: 2000 }),
      ],
      {
        captions: {
          cues: [
            { id: 'a', start: 500, end: 1500, text: 'Hello & <welcome>' },
            { id: 'b', start: 1500, end: 3000, text: 'Across the cut' },
          ],
        },
      },
    )
    const c = writeComposition(doc, {
      scene: (i, fileFor) => renderPageMarkup(doc, i, () => null, fileFor),
      caption: {
        markup: (p) => renderPageMarkup({ ...doc, pages: [p] }, 0, () => null),
      },
    })
    const d = parse(c.html)
    const root = d.querySelector('[data-composition-id="gladoffice"]')!
    const cues = [...root.querySelectorAll(':scope > .caption')]
    // one clip per cue, a cue across a cut as one, above both scenes
    expect(
      cues.map((q) => [q.getAttribute('data-start'), q.getAttribute('data-duration')]),
    ).toEqual([
      ['0.5', '1'],
      ['1.5', '1.5'],
    ])
    expect(cues.every((q) => q.classList.contains('clip'))).toBe(true)
    expect(cues.map((q) => (q as HTMLElement).style.zIndex)).toEqual(['3', '3'])
    expect(cues[0]!.textContent).toContain('Hello & <welcome>')
    expect(c.vtt).toBe(
      'WEBVTT\n\n00:00:00.500 --> 00:00:01.500\nHello &amp; &lt;welcome&gt;\n\n' +
        '00:00:01.500 --> 00:00:03.000\nAcross the cut\n',
    )
    const files = unzipSync(zipComposition(c))
    expect(strFromU8(files['captions.vtt']!)).toBe(c.vtt)
    // no captions: no clip and no file
    const plain = write({ ...doc, captions: undefined })
    expect(plain.vtt).toBeUndefined()
    expect(Object.keys(unzipSync(zipComposition(plain)))).not.toContain('captions.vtt')
  })
})

describe('the HyperFrames contract (docs/spec/video.md, 5, Contract)', () => {
  const PNG = `data:image/png;base64,${btoa('\x89PNG\r\n\x1a\n')}`
  const SVG = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8"/></svg>')}`
  const MP4 = 'data:video/mp4;base64,AAAAIGZ0eXBpc29t'
  const clipVideo = (id: string, time?: { start: number; end: number }) => ({
    ...createMedia({ kind: 'video', src: MP4, mimeType: 'video/mp4', poster: PNG }),
    id,
    ...(time ? { time } : {}),
  })
  /** two scenes with every kind of clip: element times, videos, a sound, captions, an embed and a link */
  const rich = (): ArtboardDocument =>
    video(
      [
        page(
          [
            {
              ...createText({ text: 'Read more' }),
              id: 'linked',
              link: { url: 'https://example.com/x' },
            } as never,
            { ...createImage({ src: PNG }), id: 'photo' },
            { ...createImage({ src: SVG }), id: 'logo', time: { start: 500, end: 2500 } },
            clipVideo('inside', { start: 1000, end: 3000 }),
            clipVideo('free'),
            {
              id: 'frame',
              type: 'embed',
              kind: 'iframe',
              code: '<iframe src="https://www.youtube.com/embed/abc"></iframe>',
              src: 'https://www.youtube.com/embed/abc',
              host: 'youtube.com',
              x: 0,
              y: 0,
              width: 320,
              height: 180,
              rotation: 0,
            } as never,
            {
              id: 'snippet',
              type: 'embed',
              kind: 'snippet',
              code: '<script>alert(1)</script><img src=x onerror=alert(2)>',
              host: '',
              x: 0,
              y: 0,
              width: 320,
              height: 180,
              rotation: 0,
            } as never,
          ],
          { advanceAfter: 4000 },
        ),
        page([{ ...createShape(), id: 'late', time: { start: 1000 } }], { advanceAfter: 3000 }),
      ],
      {
        audio: [{ id: 'm', track: 'music', src: WAV, name: 'Theme', start: 0, duration: 9000 }],
        captions: { cues: [{ id: 'c', start: 500, end: 1500, text: 'Hello' }] },
      },
    )
  const writeRich = () => {
    const doc = rich()
    return writeComposition(doc, {
      scene: (i, fileFor) => renderPageMarkup(doc, i, () => null, fileFor),
      caption: { markup: (p) => renderPageMarkup({ ...doc, pages: [p] }, 0, () => null) },
    })
  }
  const timed = (d: Document) =>
    [...d.querySelectorAll('[data-start]')].filter((n) => !n.matches('#root'))

  it("the page has the viewport of the document's size and no zoom", () => {
    const { html } = writeRich()
    expect(html.startsWith('<!doctype html>')).toBe(true)
    expect(html).toMatch(/<html[\s>]/)
    expect(html).toMatch(/<body>/)
    const d = parse(html)
    expect(d.querySelector('meta[name="viewport"]')!.getAttribute('content')).toBe(
      'width=1920, height=1080',
    )
    expect(html).toMatch(/html,body\{margin:0;/)
    expect(html).not.toMatch(/(^|[;{\s"])zoom\s*:/)
  })

  it('the root carries the composition contract', () => {
    const c = writeRich()
    const d = parse(c.html)
    const root = d.querySelector('#root')!
    expect(d.querySelector('[data-composition-id]')).toBe(root)
    expect(root.getAttribute('data-composition-id')).toBe('gladoffice')
    expect(root.getAttribute('data-start')).toBe('0')
    expect(root.getAttribute('data-width')).toBe('1920')
    expect(root.getAttribute('data-height')).toBe('1080')
    expect(root.hasAttribute('data-no-timeline')).toBe(true)
    const duration = Number(root.getAttribute('data-duration'))
    expect(duration).toBe(c.plan.duration / 1000)
    // no clip of the root runs past it (times inside a composition are its own)
    for (const clip of [...root.children].filter((n) => n.hasAttribute('data-start'))) {
      const end =
        Number(clip.getAttribute('data-start')) + Number(clip.getAttribute('data-duration') ?? 0)
      expect(end, clip.id).toBeLessThanOrEqual(duration + 1e-9)
    }
    // every composition id once, every composition without a timeline
    const ids = [...d.querySelectorAll('[data-composition-id]')].map((n) =>
      n.getAttribute('data-composition-id'),
    )
    expect(new Set(ids).size).toBe(ids.length)
    for (const n of d.querySelectorAll('[data-composition-id]'))
      expect(n.hasAttribute('data-no-timeline'), n.id).toBe(true)
  })

  it('every timed clip has an id, a start, a duration and the clip class', () => {
    const d = parse(writeRich().html)
    const clips = timed(d)
    const ids = clips.map((n) => n.id)
    expect(ids.every(Boolean)).toBe(true)
    expect(new Set(ids).size).toBe(ids.length)
    for (const n of clips) {
      if (n.localName === 'video' || n.localName === 'audio') continue
      expect(n.classList.contains('clip'), n.id).toBe(true)
      expect(n.hasAttribute('data-duration'), n.id).toBe(true)
    }
    // a top-level clip holding markup is an inline composition
    for (const n of d.querySelector('#root')!.children)
      if (n.localName === 'div') expect(n.hasAttribute('data-composition-id'), n.id).toBe(true)
  })

  it('a caption cue is an inline composition on the captions track', () => {
    const d = parse(writeRich().html)
    const cue = d.querySelector('#root > .caption')!
    expect(cue.getAttribute('data-composition-id')).toBe(cue.id)
    expect(cue.hasAttribute('data-no-timeline')).toBe(true)
    expect(cue.getAttribute('data-track-kind')).toBe('captions')
    expect([cue.getAttribute('data-width'), cue.getAttribute('data-height')]).toEqual([
      '1920',
      '1080',
    ])
  })

  it("a video inside an element's clip is timed inside an inline composition", () => {
    const c = writeRich()
    const d = parse(c.html)
    const node = [...d.querySelectorAll('[data-el-id]')].find(
      (n) => n.getAttribute('data-el-id') === 'inside',
    )!
    const host = node.parentElement!
    expect(host.classList.contains('clip')).toBe(true)
    expect(host.getAttribute('data-composition-id')).toBe(host.id)
    expect(host.hasAttribute('data-no-timeline')).toBe(true)
    expect([host.getAttribute('data-start'), host.getAttribute('data-duration')]).toEqual([
      '1',
      '2',
    ])
    // the video's times are the host's own
    const player = node.querySelector('video')!
    expect([player.getAttribute('data-start'), player.getAttribute('data-duration')]).toEqual([
      '0',
      '2',
    ])
    // a timed element without a video stays a plain clip
    const logo = [...d.querySelectorAll('[data-el-id]')].find(
      (n) => n.getAttribute('data-el-id') === 'logo',
    )!
    expect(logo.parentElement!.hasAttribute('data-composition-id')).toBe(false)
    // no video sits inside a timed element that is not a composition
    for (const v of d.querySelectorAll('video')) {
      for (let p = v.parentElement; p; p = p.parentElement)
        if (p.hasAttribute('data-start'))
          expect(p.hasAttribute('data-composition-id'), v.id).toBe(true)
    }
  })

  it('every timed video is muted or declares its audio', () => {
    const d = parse(writeRich().html)
    const players = [...d.querySelectorAll('video')]
    expect(players).toHaveLength(2)
    for (const v of players) {
      expect(v.id).toBeTruthy()
      expect(v.hasAttribute('data-start')).toBe(true)
      expect(v.hasAttribute('muted') !== (v.getAttribute('data-has-audio') === 'true')).toBe(true)
    }
  })

  it('an SVG picture and every data URL become files of the zip', () => {
    const c = writeRich()
    expect(c.html).not.toMatch(/data:/i)
    const d = parse(c.html)
    const logo = [...d.querySelectorAll('[data-el-id]')].find(
      (n) => n.getAttribute('data-el-id') === 'logo',
    )!
    const src = logo.querySelector('img')!.getAttribute('src')!
    expect(src).toMatch(/^media\/[\w.-]+\.svg$/)
    expect(new TextDecoder().decode(c.media.get(src))).toContain('<svg')
    // every address in the page is a file of the zip (or a fragment)
    const files = new Set([...c.media.keys()])
    for (const n of d.querySelectorAll('[src],[poster]'))
      for (const a of ['src', 'poster'])
        if (n.hasAttribute(a)) expect(files.has(n.getAttribute(a)!), n.getAttribute(a)!).toBe(true)
    for (const m of c.html.matchAll(/url\(\s*["']?([^"')]+)/g))
      expect(m[1]!.startsWith('#') || files.has(m[1]!), m[1]).toBe(true)
  })

  it('the export holds nothing active and no outside address', () => {
    const { html } = writeRich()
    expect(html).not.toMatch(/<(script|iframe|object|embed|base|link|frame|portal)\b/i)
    expect(html).not.toMatch(/\son[a-z]+\s*=/i)
    expect(html).not.toMatch(/javascript:/i)
    expect(html).not.toMatch(/\s(src|href|poster|xlink:href|action|data-[a-z-]+)="(https?:)?\/\//i)
    expect(html).not.toMatch(/url\(\s*["']?(https?:)?\/\//i)
    // the embed is its placeholder card, the link its text
    const d = parse(html)
    const el = (id: string) =>
      [...d.querySelectorAll('[data-el-id]')].find((n) => n.getAttribute('data-el-id') === id)!
    expect(el('frame').querySelector('svg')).not.toBeNull()
    expect(el('linked').textContent).toContain('Read more')
    expect(el('linked').hasAttribute('href')).toBe(false)
    expect(d.querySelectorAll('[href]:not([href^="#"])')).toHaveLength(0)
  })
})
