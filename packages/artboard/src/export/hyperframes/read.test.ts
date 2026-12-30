// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Reading a HyperFrames composition (docs/spec/video.md, 5, Import).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import type { ArtboardDocument, CanvasElement, MediaElement, Page } from '../../types'
import { createMedia } from '../../media/media'
import { createDocument, createPage, createShape } from '../../utils/factory'
import { parseKeyframes } from '../../animation/effects/keyframes'
import { sampleTimeline } from '../../animation/sample'
import { buildTimeline, pageContext } from '../../animation/timeline'
import { renderPageMarkup } from '../html/render'
import { contentOrigin } from '@gladoffice/ui/content-frame'
import { cleanComposition, importHyperFrames, IMPORT_CSP } from './import'
import { MEASURED } from './measure-protocol'
import {
  clipsOf,
  compositionDocument,
  cssKeyframes,
  isHyperFramesComposition,
  parseTransform,
  resolveClipTimes,
  unrollAnimation,
  withImportedScene,
  type MeasuredComposition,
} from './read'
import { writeComposition } from './write'
import { parseGladOfficeFile, serializeDoc } from '../gladoffice-file'

const FIXTURE = readFileSync(
  join(import.meta.dirname, '../../../../../fixtures/hyperframes/harbour-title.html'),
  'utf8',
)
const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html')
/** a composition from someone who means harm: everything here must neither run nor load */
const MALICIOUS = `<!doctype html><html><head>
<base href="https://evil.example/">
<meta http-equiv="refresh" content="0;url=https://evil.example/">
<link rel="stylesheet" href="https://evil.example/a.css">
<style>@import url("https://evil.example/b.css"); @import 'https://evil.example/c.css';
.t{background:url(https://evil.example/bg.png)} .u{background:url(//evil.example/p.png)}</style>
<script>window.parent.__ran = 1</script>
<script src="https://cdn.example.com/gsap.min.js"></script>
</head><body>
<div id="root" data-composition-id="x" data-start="0" data-duration="2" data-width="640" data-height="360">
<h1 class="t" onclick="window.parent.__ran = 2" style="background-image:url('https://evil.example/s.png')">Title</h1>
<img src="missing.png" onerror="window.parent.__ran = 3">
<img src="https://evil.example/i.png" srcset="https://evil.example/i2.png 2x">
<a href="javascript:window.parent.__ran = 4">link</a>
<svg><a xlink:href="javascript:alert(1)"><text>x</text></a><image href="https://evil.example/s.svg"/><a><set attributeName="href" to="javascript:alert(1)"/></a></svg>
<iframe src="https://evil.example/"></iframe>
<object data="https://evil.example/x.swf"></object>
<embed src="https://evil.example/x">
<form action="https://evil.example/"><button formaction="https://evil.example/">go</button></form>
<template shadowrootmode="open"><img src="https://evil.example/shadow.png" onerror="window.parent.__ran = 5"></template>
<video src="data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==" data-start="0"></video>
<a ping="https://evil.example/ping" href="https://evil.example/">away</a>
</div></body></html>`
/** the clips of a page's composition and their times */
function timesOf(html: string) {
  const root = parse(html).querySelector('[data-composition-id]')!
  let n = 0
  const ids = new Map<Element, string>()
  const idOf = (el: Element) => {
    if (!ids.has(el)) ids.set(el, el.id || `c${++n}`)
    return ids.get(el)!
  }
  return resolveClipTimes(clipsOf(root, idOf))
}

/**
 * An import started with `html`, its measuring frame once it is framed, and what the app
 * sends it (the content page is not loaded in jsdom: it is played by `ready` and `answer`)
 */
async function importing(html: string, name = 'evil.html') {
  const frames: HTMLIFrameElement[] = []
  const append = document.body.append.bind(document.body)
  const spy = vi.spyOn(document.body, 'append').mockImplementation((...nodes) => {
    for (const n of nodes) if (n instanceof HTMLIFrameElement) frames.push(n)
    append(...nodes)
  })
  const file = Object.assign(new Blob([html], { type: 'text/html' }), { name })
  const done = importHyperFrames(file)
  done.catch(() => undefined)
  await vi.waitFor(() => expect(frames).toHaveLength(1))
  spy.mockRestore()
  const frame = frames[0]!
  const sent: unknown[] = []
  vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation((message: unknown) => {
    sent.push(message)
  })
  return { frame, sent, done }
}
/** a message to the app from `frame`'s page (sandboxed: origin "null") */
const answer = (frame: HTMLIFrameElement, data: unknown, origin = 'null') =>
  window.dispatchEvent(new MessageEvent('message', { source: frame.contentWindow, origin, data }))
const ready = (frame: HTMLIFrameElement) => answer(frame, { type: 'gladoffice-content-ready' })

describe('reading a HyperFrames composition', () => {
  it('finds a composition in an HTML file or a zip, and nothing in other files', () => {
    expect(isHyperFramesComposition(FIXTURE)).toBe(true)
    expect(isHyperFramesComposition(strToU8(FIXTURE))).toBe(true)
    expect(isHyperFramesComposition(zipSync({ 'index.html': strToU8(FIXTURE) }))).toBe(true)
    expect(isHyperFramesComposition('<!doctype html><p>hello</p>')).toBe(false)
    expect(isHyperFramesComposition(zipSync({ 'a.txt': strToU8('x') }))).toBe(false)
  })

  it('a relative data-start resolves to the end of the clip it names', () => {
    const t = timesOf(FIXTURE)
    expect(t.get('intro')).toEqual({ start: 500, duration: 2500 })
    // intro ends at 3 s; + 0.5
    expect(t.get('outro')).toEqual({ start: 3500, duration: 2000 })
    const r = resolveClipTimes([
      { id: 'a', start: '1', duration: '2', host: null },
      { id: 'b', start: 'a - 0.5', duration: '1', host: null },
      { id: 'c', start: 'b', duration: null, host: null },
      // a cycle, an unknown clip and a clip in another composition stay at 0
      { id: 'x', start: 'y', duration: '1', host: null },
      { id: 'y', start: 'x', duration: '1', host: null },
      { id: 'z', start: 'nope + 2', duration: '1', host: null },
      // a nested composition's clips are local to it; images last 3 s
      { id: 'host', start: 'a', duration: '5', host: null },
      { id: 'inner', start: '2', duration: null, host: 'host', kind: 'img' },
      { id: 'w', start: 'a', duration: '1', host: 'host' },
    ])
    expect(r.get('b')).toEqual({ start: 2500, duration: 1000 })
    expect(r.get('c')).toEqual({ start: 3500 })
    expect(r.get('x')!.start + r.get('y')!.start).toBeLessThanOrEqual(1000)
    expect(r.get('z')!.start).toBe(0)
    expect(r.get('inner')).toEqual({ start: 5000, duration: 3000 })
    expect(r.get('w')!.start).toBe(3000)
  })

  it('reads transforms and keyframes as the keyframes effect plays them', () => {
    const box = { width: 200, height: 100 }
    expect(parseTransform('translateY(40px) scale(0.9)', box)).toEqual({ y: 40, scale: 0.9 })
    expect(parseTransform('translate(50%, -10%) rotate(0.5turn)', box)).toEqual({
      x: 100,
      y: -10,
      rotate: 180,
    })
    expect(parseTransform('matrix(1, 0, 0, 1, 0, 0)', box)).toBeNull()
    expect(parseTransform('none', box)).toEqual({})
    const { list, unsupported } = cssKeyframes(
      [
        { offset: 0, style: { opacity: '0', 'background-color': 'red' } },
        { offset: 1, style: { opacity: '1', 'animation-timing-function': 'ease-in' } },
      ],
      box,
    )
    expect(list).toEqual([
      { offset: 0, opacity: 0 },
      { offset: 1, opacity: 1, ease: 'ease-in' },
    ])
    expect(unsupported).toEqual(['background-color'])
    // two runs, the second backwards
    const run = unrollAnimation(
      [
        { offset: 0, x: -20 },
        { offset: 1, x: 20 },
      ],
      { duration: 1000, iterations: 2, direction: 'alternate', easing: 'linear' },
      Infinity,
    )
    expect(run.duration).toBe(2000)
    expect(run.list.map((k) => [k.offset, k.x])).toEqual([
      [0, -20],
      [0.5, 20],
      [0.5, 20],
      [1, -20],
    ])
  })

  it("skew, blur and inset keyframes import as the keyframes effect's skew, blur and inset", () => {
    const box = { width: 200, height: 100 }
    expect(parseTransform('translateX(10px) rotate(5deg) skew(12deg, -4deg)', box)).toEqual({
      x: 10,
      rotate: 5,
      skewX: 12,
      skewY: -4,
    })
    expect(parseTransform('skewY(0.05turn)', box)).toEqual({ skewY: 18 })
    expect(parseTransform('scale(2) skewX(10deg) skewY(0deg)', box)).toEqual({
      scale: 2,
      skewX: 10,
      skewY: 0,
    })
    const { list, unsupported } = cssKeyframes(
      [
        {
          offset: 0,
          style: { transform: 'skewX(-20deg)', filter: 'blur(8px)', 'clip-path': 'inset(0 50%)' },
        },
        {
          offset: 0.5,
          style: { filter: 'blur(0.25em)', 'clip-path': 'inset(10px 20px 30% 0)' },
        },
        { offset: 1, style: { transform: 'none', filter: 'none', 'clip-path': 'none' } },
      ],
      box,
    )
    expect(unsupported).toEqual([])
    expect(list).toEqual([
      { offset: 0, skewX: -20, blur: 8, inset: [0, 50, 0, 50] },
      // px of the box: top and bottom of its height, right and left of its width
      { offset: 0.5, blur: 4, inset: [10, 10, 30, 0] },
      { offset: 1, skewX: 0, blur: 0, inset: [0, 0, 0, 0] },
    ])
  })

  it('a transform that leaves out a function another keyframe names has it at rest there', () => {
    const { list, unsupported } = cssKeyframes(
      [
        { offset: 0, style: { transform: 'translate3d(100%, 0, 0) skewX(-30deg)' } },
        // no transform here: the values pass through
        { offset: 0.3, style: { opacity: '1' } },
        { offset: 0.6, style: { transform: 'skewX(20deg)' } },
        // a property of its own beside the transform stays
        { offset: 0.8, style: { transform: 'none', translate: '5px 6px' } },
        { offset: 1, style: { transform: 'none' } },
      ],
      { width: 200, height: 100 },
    )
    expect(unsupported).toEqual([])
    expect(list).toEqual([
      { offset: 0, x: 200, y: 0, skewX: -30 },
      { offset: 0.3, opacity: 1 },
      { offset: 0.6, x: 0, y: 0, skewX: 20 },
      { offset: 0.8, x: 5, y: 6, skewX: 0 },
      { offset: 1, x: 0, y: 0, skewX: 0 },
    ])
  })

  it("brightness, saturate and a rounded inset import as the effect's grade and radius", () => {
    const box = { width: 200, height: 100 }
    const { list, unsupported } = cssKeyframes(
      [
        {
          offset: 0,
          style: {
            filter: 'brightness(0.5) blur(2px) saturate(150%)',
            'clip-path': 'inset(10% round 12px)',
          },
        },
        // a field this keyframe leaves out is at rest here, as CSS reads it
        { offset: 0.5, style: { filter: 'brightness(2)', 'clip-path': 'inset(0)' } },
        { offset: 1, style: { filter: 'none', 'clip-path': 'none' } },
      ],
      box,
    )
    expect(unsupported).toEqual([])
    expect(list).toEqual([
      { offset: 0, blur: 2, brightness: 0.5, saturate: 1.5, inset: [10, 10, 10, 10], round: 12 },
      { offset: 0.5, blur: 0, brightness: 2, saturate: 1, inset: [0, 0, 0, 0], round: 0 },
      { offset: 1, blur: 0, brightness: 1, saturate: 1, inset: [0, 0, 0, 0], round: 0 },
    ])
  })

  it('a skew the player cannot compose, other filters and an uneven radius are reported', () => {
    const box = { width: 200, height: 100 }
    // the player draws skew after the move, turn and scale; a skew pair is no single skew
    expect(parseTransform('skewX(10deg) translateX(5px)', box)).toBeNull()
    expect(parseTransform('skewX(10deg) skewY(10deg)', box)).toBeNull()
    expect(parseTransform('skew(10deg) skew(5deg)', box)).toBeNull()
    const { list, unsupported } = cssKeyframes(
      [
        {
          offset: 0,
          style: {
            transform: 'skewX(10deg) rotate(4deg)',
            filter: 'blur(2px) blur(1px)',
            'clip-path': 'inset(5% round 8px 4px)',
          },
        },
        {
          offset: 0.5,
          style: { filter: 'blur(2px) sepia(1)', 'clip-path': 'inset(5% round 10%)' },
        },
        { offset: 1, style: { filter: 'contrast(2)', 'clip-path': 'circle(40%)', opacity: '1' } },
      ],
      box,
    )
    expect(unsupported.sort()).toEqual(['clip-path', 'filter', 'transform'])
    expect(list).toEqual([{ offset: 0 }, { offset: 0.5 }, { offset: 1, opacity: 1 }])
  })

  it('a composition with CSS animations imports as a scene with timed elements and keyframes effects', () => {
    // the fixture as the frame measures it (import.ts)
    const measured: MeasuredComposition = {
      width: 1280,
      height: 720,
      duration: 6000,
      name: 'Harbour title',
      keyframes: {
        'rise-in': [
          { offset: 0, style: { opacity: '0', transform: 'translateY(40px) scale(0.9)' } },
          { offset: 1, style: { opacity: '1', transform: 'none' } },
        ],
        drift: [
          { offset: 0, style: { transform: 'translateX(-20px)' } },
          { offset: 1, style: { transform: 'translateX(20px)' } },
        ],
      },
      notes: [{ kind: 'script', gsap: false }],
      nodes: [
        {
          kind: 'box',
          name: 'band',
          box: { x: 0, y: 520, width: 1280, height: 80, rotation: 0 },
          fill: '#f2b134',
          animations: [],
        },
        {
          kind: 'text',
          box: { x: 120, y: 240, width: 1040, height: 120, rotation: 0 },
          time: { start: 500, duration: 2500 },
          text: 'Morning at the harbour',
          font: {
            family: 'sans-serif',
            size: 96,
            weight: 700,
            italic: false,
            color: '#ffffff',
            align: 'center',
            lineHeight: 1.25,
            letterSpacing: 0,
          },
          animations: [
            {
              name: 'rise-in',
              duration: 800,
              delay: 200,
              iterations: 1,
              direction: 'normal',
              easing: 'ease-out',
            },
          ],
        },
        {
          kind: 'text',
          box: { x: 120, y: 400, width: 1040, height: 60, rotation: 0 },
          time: { start: 3500, duration: 2000 },
          text: 'Boats leave at seven',
          font: {
            family: 'sans-serif',
            size: 40,
            weight: 400,
            italic: false,
            color: '#c7d7e2',
            align: 'center',
            lineHeight: 1.5,
            letterSpacing: 0,
          },
          animations: [
            {
              name: 'drift',
              duration: 1000,
              delay: 0,
              iterations: 2,
              direction: 'alternate',
              easing: 'linear',
            },
          ],
        },
      ],
    }
    const { doc, notes } = compositionDocument(measured)
    expect(doc.kind).toBe('video')
    expect(doc.width).toBe(1280)
    expect(doc.pages).toHaveLength(1)
    const scene = doc.pages[0]!
    expect(scene.advanceAfter).toBe(6000)
    const [band, title, note] = scene.elements as CanvasElement[]
    expect(band!.type).toBe('shape')
    // a node's own id names it; one without keeps no name, so it is shown by its text
    expect(band!.name).toBe('band')
    expect(title!.name).toBeUndefined()
    expect(band!.time).toBeUndefined()
    expect(title!.type).toBe('text')
    expect(title!.time).toEqual({ start: 500, end: 3000 })
    expect(note!.time).toEqual({ start: 3500, end: 5500 })
    expect(title!.animation!.effect).toBe('keyframes')
    expect(title!.animation!.duration).toBe(800)
    const kf = parseKeyframes(title!.animation!.params!.kf)
    expect(kf[0]).toMatchObject({ offset: 0, opacity: 0, y: 40, scale: 0.9, ease: 'ease-out' })
    expect(kf[1]).toMatchObject({ offset: 1, opacity: 1 })
    expect(note!.animation!.duration).toBe(2000)
    // the chain: the note's step at its own start, the title's 200 ms into its own time
    expect(note!.animation!.order).toBeLessThan(title!.animation!.order)
    expect(note!.animation!.delay).toBe(0)
    expect(title!.animation!.delay).toBe(200)
    // as the engine plays it: the title rises from 700 ms on the video's clock
    const timeline = buildTimeline(scene, pageContext(doc, scene))
    const at = (t: number) => sampleTimeline(timeline, t).get(title!.id)!
    expect(at(600).opacity).toBe(0)
    expect(at(1100).opacity!).toBeGreaterThan(0)
    expect(at(1600).opacity ?? 1).toBe(1)
    expect(at(3100).visible).toBe(false)
    expect(notes).toEqual([{ kind: 'script', gsap: false }])
  })

  it('scripts in an imported composition never run', () => {
    const { html, notes } = cleanComposition(
      FIXTURE.replace('<h1 class="title">', '<h1 class="title" onclick="alert(1)">').replace(
        '</style>',
        '</style><link rel="stylesheet" href="https://example.com/a.css"><script src="https://cdn.example.com/gsap.min.js"></script>',
      ),
      new Map(),
    )
    const d = parse(html)
    expect(d.querySelectorAll('script')).toHaveLength(0)
    expect(html).not.toMatch(/onclick|__hyperframesScriptRan|example\.com/)
    const csp = d.querySelector('meta[http-equiv="Content-Security-Policy"]')!
    expect(csp.getAttribute('content')).toBe(IMPORT_CSP)
    expect(IMPORT_CSP).toMatch(/^default-src 'none'/)
    expect(IMPORT_CSP).not.toMatch(/script-src/)
    expect(notes).toContainEqual({ kind: 'script', gsap: true })
    expect(notes).toContainEqual({ kind: 'remote', count: 1 })
    // the file's own files become data URLs
    const own = cleanComposition(
      '<div data-composition-id="x" data-start="0"><img src="./media/a.png"></div>',
      new Map([['media/a.png', new Uint8Array([1, 2, 3])]]),
    )
    expect(own.html).toContain('src="data:image/png;base64,AQID"')
  })

  it('a malicious composition is cleaned of everything that could run or load', () => {
    const { html, notes } = cleanComposition(MALICIOUS, new Map())
    const d = parse(html)
    expect(
      d.querySelectorAll(
        'script,iframe,object,embed,base,template,link,noscript,frame,portal,fencedframe,set',
      ),
    ).toHaveLength(0)
    // the policy is the head's first element, the only http-equiv left
    const metas = d.querySelectorAll('meta[http-equiv]')
    expect(metas).toHaveLength(1)
    expect(d.head.firstElementChild).toBe(metas[0])
    expect(metas[0]!.getAttribute('content')).toBe(IMPORT_CSP)
    for (const el of d.querySelectorAll('*'))
      for (const a of el.attributes)
        expect(a.name, el.localName).not.toMatch(/^on|^(srcset|action|formaction|ping)$/i)
    expect(html).not.toMatch(/javascript:|evil\.example|@import|data:text\/html/i)
    // what the file meant is still there to read
    expect(d.querySelector('h1')!.textContent).toBe('Title')
    expect(d.querySelector('a')!.textContent).toBe('link')
    expect(notes).toContainEqual({ kind: 'script', gsap: true })
    const remote = notes.find((n) => n.kind === 'remote') as { count: number }
    expect(remote.count).toBeGreaterThanOrEqual(8)
  })

  it('the measuring frame is on the content origin and is removed after the import', async () => {
    const before = document.body.innerHTML
    const { frame, sent, done } = await importing(MALICIOUS)
    // the content origin's page, sandboxed to an opaque origin; nothing of the file on ours
    expect(frame.src).toMatch(new RegExp(`^${contentOrigin()}/measure-hyperframes\\.`))
    expect(frame.getAttribute('sandbox')!.split(/\s+/)).toEqual(['allow-scripts'])
    expect(frame.hasAttribute('srcdoc')).toBe(false)
    expect([frame.style.width, frame.style.height]).toEqual(['640px', '360px'])
    // it is sent the cleaned page once it says it is ready, and only then
    expect(sent).toHaveLength(0)
    ready(frame)
    expect(sent).toHaveLength(1)
    const message = sent[0] as { type: string; html: string; name: string; notes: unknown[] }
    expect([message.type, message.name]).toEqual(['gladoffice-content', 'evil'])
    expect(message.html).not.toMatch(/<script|\son[a-z]+=|javascript:|evil\.example/i)
    expect(message.notes).toContainEqual({ kind: 'script', gsap: true })
    // what went wrong there is the import's error; the frame is gone
    answer(frame, { type: MEASURED, error: 'The file holds no composition.' })
    await expect(done).rejects.toThrow('The file holds no composition.')
    expect(frame.isConnected).toBe(false)
    expect(document.body.innerHTML).toBe(before)
    expect((window as { __ran?: number }).__ran).toBeUndefined()
  })

  it("only the measuring frame's answer is taken", async () => {
    const { frame, done } = await importing(FIXTURE, 'harbour.html')
    ready(frame)
    const measured = {
      width: 1280,
      height: 720,
      name: 'harbour',
      nodes: [
        {
          kind: 'text',
          box: { x: 120, y: 240, width: 1040, height: 120, rotation: 0 },
          text: 'Morning at the harbour',
          font: {
            family: 'sans-serif',
            size: 96,
            weight: 700,
            italic: false,
            color: '#ffffff',
            align: 'center',
            lineHeight: 1.25,
            letterSpacing: 0,
          },
          animations: [],
        },
        // a picture from an address, not its bytes: dropped
        {
          kind: 'image',
          box: { x: 0, y: 0, width: 10, height: 10, rotation: 0 },
          src: 'https://evil.example/i.png',
          animations: [],
        },
      ],
      keyframes: {},
      notes: [],
    }
    const forged = { ...measured, nodes: [] }
    // from the app's own window, or with an origin, it is not the content page's answer
    window.dispatchEvent(
      new MessageEvent('message', {
        source: window,
        origin: 'null',
        data: { type: MEASURED, measured: forged },
      }),
    )
    answer(frame, { type: MEASURED, measured: forged }, 'https://evil.example')
    answer(frame, { type: MEASURED, measured })
    const { doc } = await done
    const elements = doc.pages[0]!.elements
    expect(elements).toHaveLength(1)
    expect(elements[0]).toMatchObject({ type: 'text', x: 120, y: 240, width: 1040 })
    expect(frame.isConnected).toBe(false)
  })

  it('a scripted composition keeps its static layout and notes the script', () => {
    const gsap = cleanComposition(
      '<div data-composition-id="x" data-start="0" data-duration="3" data-width="640" data-height="360">' +
        '<h1 id="title" style="opacity:1">Harbour</h1></div>' +
        '<script>window.__timelines={x:gsap.timeline().from("#title",{opacity:0})}</script>',
      new Map(),
    )
    const title = parse(gsap.html).getElementById('title')!
    expect([title.textContent, title.getAttribute('style')]).toEqual(['Harbour', 'opacity:1'])
    expect(gsap.notes).toEqual([{ kind: 'script', gsap: true }])
    const plain = cleanComposition(
      '<div data-composition-id="x" data-start="0"><p>Hi</p></div><script>console.log(1)</script>',
      new Map(),
    )
    expect(plain.notes).toEqual([{ kind: 'script', gsap: false }])
  })

  it('an exported composition imports back with the same times', () => {
    const page = (elements: CanvasElement[], extra: Partial<Page> = {}): Page => ({
      ...createPage(),
      elements,
      ...extra,
    })
    const doc: ArtboardDocument = {
      ...createDocument({ width: 1920, height: 1080 }),
      kind: 'video',
      pages: [
        page([{ ...createShape(), id: 'one', time: { start: 500, end: 2000 } }], {
          advanceAfter: 3000,
        }),
        page([{ ...createShape(), id: 'two', time: { start: 1200 } }], {
          advanceAfter: 4000,
          transition: { effect: 'fade', duration: 600 },
        }),
      ],
      audio: [
        {
          id: 'm',
          track: 'music',
          src: `data:audio/wav;base64,${btoa('RIFFxxxxWAVE')}`,
          name: 'Theme',
          start: 1000,
          duration: 5000,
          offset: 250,
          volume: 0.8,
          fadeIn: 500,
          fadeOut: 700,
        },
      ],
    }
    const { html } = writeComposition(doc, {
      scene: (i, fileFor) => renderPageMarkup(doc, i, () => null, fileFor),
    })
    const t = timesOf(html)
    expect(t.get('scene-1')).toEqual({ start: 0, duration: 3600 })
    expect(t.get('scene-2')).toEqual({ start: 3000, duration: 4000 })
    // the elements' clips, on the root's clock: their scene's start added
    expect(t.get('scene-1-t1')).toEqual({ start: 500, duration: 1500 })
    expect(t.get('scene-2-t1')).toEqual({ start: 3000 + 1200, duration: 4000 - 1200 })
    expect(t.get('sound-1')).toEqual({ start: 1000, duration: 5000 })
    const sound = parse(html).getElementById('sound-1')!
    expect(sound.getAttribute('data-media-start')).toBe('0.25')
    expect(sound.getAttribute('data-volume')).toBe('0.8')
    // read into a document: each element's time as written
    const measured: MeasuredComposition = {
      width: 1920,
      height: 1080,
      duration: 7000,
      name: 'Round trip',
      keyframes: {},
      notes: [],
      nodes: [
        {
          kind: 'box',
          name: 'one',
          fill: '#5b6cf4',
          box: { x: 0, y: 0, width: 10, height: 10, rotation: 0 },
          time: t.get('scene-1-t1'),
          animations: [],
        },
        {
          kind: 'box',
          name: 'two',
          fill: '#5b6cf4',
          box: { x: 0, y: 0, width: 10, height: 10, rotation: 0 },
          time: t.get('scene-2-t1'),
          animations: [],
        },
      ],
    }
    const back = compositionDocument(measured).doc.pages[0]!.elements
    expect(back.map((e) => e.time)).toEqual([{ start: 500, end: 2000 }, { start: 4200 }])
  })

  it('HyperFrames keeps media start, rate, volume and fades both ways', () => {
    const video = {
      ...createMedia({ kind: 'video', src: 'data:video/mp4;base64,AAAA', mimeType: 'video/mp4' }),
      id: 'v',
      volume: 0.5,
      time: { start: 1000, end: 3000 },
      clip: { offset: 1500, rate: 2, fadeIn: 200, fadeOut: 400 },
    }
    const talk = {
      ...createMedia({
        kind: 'audio',
        src: `data:audio/wav;base64,${btoa('RIFFxxxxWAVE')}`,
        mimeType: 'audio/wav',
      }),
      id: 'a',
      clip: { offset: 500, rate: 0.5 },
    }
    const doc: ArtboardDocument = {
      ...createDocument({ width: 1920, height: 1080 }),
      kind: 'video',
      pages: [{ ...createPage(), advanceAfter: 4000, elements: [video, talk] }],
    }
    const { html } = writeComposition(doc, {
      scene: (i, fileFor) => renderPageMarkup(doc, i, () => null, fileFor),
    })
    const page = parse(html)
    const player = page.querySelector('video')!
    const attrs = (el: Element, names: string[]) =>
      Object.fromEntries(names.map((n) => [n, el.getAttribute(n)]))
    expect(
      attrs(player, [
        'data-start',
        'data-duration',
        'data-media-start',
        'data-playback-rate',
        'data-volume',
        'data-fade-in',
        'data-fade-out',
        'data-has-audio',
      ]),
    ).toEqual({
      // on the clock of the element's clip that holds it, an inline composition (5, Contract)
      'data-start': '0',
      'data-duration': '2',
      'data-media-start': '1.5',
      'data-playback-rate': '2',
      'data-volume': '0.5',
      'data-fade-in': '0.2',
      'data-fade-out': '0.4',
      'data-has-audio': 'true',
    })
    const sound = page.querySelector('audio')!
    expect(attrs(sound, ['data-media-start', 'data-playback-rate'])).toEqual({
      'data-media-start': '0.5',
      'data-playback-rate': '0.5',
    })
    // on the root's clock: the clip holding it starts at 1 s
    const times = timesOf(html)
    expect(times.get(player.id)).toEqual({ start: 1000, duration: 2000 })
    // read back as import.ts reads the attributes
    const secs = (el: Element, a: string) => Math.round(Number(el.getAttribute(a)) * 1000)
    const measured: MeasuredComposition = {
      width: 1920,
      height: 1080,
      duration: 4000,
      name: 'Clips',
      keyframes: {},
      notes: [],
      nodes: [player, sound].map((el) => ({
        kind: el.tagName === 'VIDEO' ? ('video' as const) : ('audio' as const),
        name: el.id,
        box: { x: 0, y: 0, width: 960, height: 540, rotation: 0 },
        time:
          el.tagName === 'VIDEO'
            ? times.get(el.id)
            : { start: secs(el, 'data-start'), duration: 2000 },
        src: el.tagName === 'VIDEO' ? video.src : talk.src,
        media: {
          ...(el.hasAttribute('data-volume')
            ? { volume: Number(el.getAttribute('data-volume')) }
            : {}),
          mediaStart: secs(el, 'data-media-start'),
          ...(el.hasAttribute('data-fade-in') ? { fadeIn: secs(el, 'data-fade-in') } : {}),
          ...(el.hasAttribute('data-fade-out') ? { fadeOut: secs(el, 'data-fade-out') } : {}),
          rate: Number(el.getAttribute('data-playback-rate')),
          sound: true,
        },
        animations: [],
      })),
    }
    const [v, a] = compositionDocument(measured).doc.pages[0]!.elements as MediaElement[]
    expect([v!.clip, v!.volume]).toEqual([video.clip, 0.5])
    expect([a!.kind, a!.clip]).toEqual(['audio', talk.clip])
  })

  it('an imported scene goes after the last scene, fitted, its sounds at its start', () => {
    const doc: ArtboardDocument = {
      ...createDocument({ width: 1920, height: 1080 }),
      kind: 'video',
      pages: [{ ...createPage(), advanceAfter: 4000 }],
    }
    const imported: ArtboardDocument = {
      ...createDocument({ width: 960, height: 540 }),
      kind: 'video',
      pages: [
        { ...createPage(), elements: [{ ...createShape(), x: 10, y: 20, width: 100, height: 50 }] },
      ],
      audio: [{ id: 'a', track: 'music', src: 'pop', name: 'Pop', start: 500, duration: 1000 }],
    }
    const next = withImportedScene(doc, imported, 0)
    expect(next.pages).toHaveLength(2)
    expect(next.pages[1]!.elements[0]).toMatchObject({ x: 20, y: 40, width: 200, height: 100 })
    expect(next.audio).toMatchObject([{ src: 'pop', start: 4500, duration: 1000 }])
  })
})

describe('composition zip limits', () => {
  it('a composition zip whose entries declare more than the caps is refused before it is unpacked', async () => {
    const { compositionFiles } = await import('./read')
    const html = '<div data-composition-id="c" data-width="320" data-height="180"></div>'
    const zip = zipSync({ 'index.html': strToU8(html), 'a.png': new Uint8Array(16) })
    expect(compositionFiles(zip)?.html).toBe(html)
    // every entry declaring 1 GB: fflate would allocate it from a small file
    const lying = zip.slice()
    const view = new DataView(lying.buffer)
    for (let at = 0; at + 4 <= lying.length; at++) {
      if (view.getUint32(at, true) === 0x04034b50) view.setUint32(at + 22, 1 << 30, true)
      if (view.getUint32(at, true) === 0x02014b50) view.setUint32(at + 24, 1 << 30, true)
    }
    expect(() => compositionFiles(lying)).toThrow(/zip rejected/)
  })

  it('a long HyperFrames import survives save and reopen', () => {
    // a wobble of 40 keyframes: far over the 200 characters other parameters keep
    const frames = Array.from({ length: 40 }, (_, i) => ({
      offset: i / 39,
      style: {
        opacity: String(0.5 + (i % 2) / 2),
        transform: `translateX(${(i % 7) * 13.5}px) rotate(${i}deg)`,
      },
    }))
    const measured: MeasuredComposition = {
      width: 1280,
      height: 720,
      duration: 4000,
      name: 'Wobble',
      keyframes: { wobble: frames },
      notes: [],
      nodes: [
        {
          kind: 'box',
          name: 'disc',
          box: { x: 100, y: 100, width: 200, height: 200, rotation: 0 },
          fill: '#f2b134',
          animations: [
            {
              name: 'wobble',
              duration: 3000,
              delay: 0,
              iterations: 1,
              direction: 'normal',
              easing: 'linear',
            },
          ],
        },
      ],
    }
    const { doc } = compositionDocument(measured)
    const kf = doc.pages[0]!.elements[0]!.animation!.params!.kf as string
    expect(parseKeyframes(kf)).toHaveLength(40)
    expect(kf.length).toBeGreaterThan(1000)
    const text = serializeDoc(doc)
    const back = parseGladOfficeFile(text)
    expect(back.pages[0]!.elements[0]!.animation!.params!.kf).toBe(kf)
    expect(serializeDoc(back)).toBe(text)
  })
})
