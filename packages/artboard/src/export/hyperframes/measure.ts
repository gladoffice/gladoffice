// SPDX-License-Identifier: Apache-2.0
// The HyperFrames import's measuring (docs/spec/video.md, 5, An untrusted file): runs on the
// content origin's `measure-hyperframes` page, never on the app's (the build bundles this
// module into that page as `gladofficeMeasure`: apps/web/config/usercontent.ts). The cleaned
// page becomes that page's own document, which runs no script of the file; every element is
// measured and the measurements (plain data) go back to the app, which builds its own
// elements from them.
import { toBase64 } from '@gladoffice/platform/base64'
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { clipsOf, resolveClipTimes } from './clips'
import { MEASURED, asMeasureRequest, type MeasureAnswer } from './measure-protocol'
import type {
  CssAnimation,
  CssKeyframe,
  ImportNote,
  MeasuredComposition,
  MeasuredNode,
} from './read'

/** a CSS time list item in ms (`1s`, `200ms`) */
const ms = (v: string) => {
  const m = /^\s*(-?\d*\.?\d+)(ms|s)\s*$/.exec(v)
  return m ? Number(m[1]) * (m[2] === 's' ? 1000 : 1) : 0
}
/** a comma list, commas inside brackets kept */
const list = (v: string) => v.split(/,(?![^(]*\))/).map((s) => s.trim())

/** an element's CSS animations from its computed style */
function animationsOf(style: CSSStyleDeclaration): CssAnimation[] {
  const names = list(style.animationName || 'none')
  if (names.length === 1 && names[0] === 'none') return []
  const pick = (v: string, i: number) => {
    const all = list(v)
    return all[i % all.length] ?? ''
  }
  return names.flatMap((name, i) => {
    if (name === 'none') return []
    const count = pick(style.animationIterationCount || '1', i)
    return [
      {
        name: name.replace(/^["']|["']$/g, ''),
        duration: ms(pick(style.animationDuration || '0s', i)),
        delay: ms(pick(style.animationDelay || '0s', i)),
        iterations: count === 'infinite' ? Infinity : Number(count) || 1,
        direction: (pick(style.animationDirection || 'normal', i) ||
          'normal') as CssAnimation['direction'],
        easing: pick(style.animationTimingFunction || 'ease', i) || 'ease',
      },
    ]
  })
}

/** every `@keyframes` rule of the page, by name (the last of a name wins, as in CSS) */
function keyframesOf(doc: Document): Record<string, CssKeyframe[]> {
  const out: Record<string, CssKeyframe[]> = {}
  const visit = (rules: CSSRuleList) => {
    for (const rule of Array.from(rules)) {
      if ('cssRules' in rule && !('keyText' in rule) && !('name' in rule && 'appendRule' in rule))
        visit((rule as CSSGroupingRule).cssRules)
      if (!('appendRule' in rule && 'name' in rule)) continue
      const kr = rule as CSSKeyframesRule
      const frames: CssKeyframe[] = []
      for (const k of Array.from(kr.cssRules) as CSSKeyframeRule[]) {
        const style: Record<string, string> = {}
        for (let i = 0; i < k.style.length; i++) {
          const prop = k.style.item(i)
          style[prop] = k.style.getPropertyValue(prop)
        }
        for (const sel of k.keyText.split(',')) {
          const s = sel.trim()
          const offset = s === 'from' ? 0 : s === 'to' ? 1 : parseFloat(s) / 100
          if (Number.isFinite(offset))
            frames.push({ offset: Math.min(1, Math.max(0, offset)), style })
        }
      }
      out[kr.name] = frames
    }
  }
  for (const sheet of Array.from(doc.styleSheets)) {
    try {
      visit(sheet.cssRules)
    } catch {
      // a sheet that cannot be read is left out
    }
  }
  return out
}

/** a computed colour as `#rrggbb` (with `aa` when not opaque); null when transparent */
export function hexColour(css: string): string | null {
  const m = /rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)/i.exec(
    css,
  )
  if (!m) return /^#[0-9a-f]{3,8}$/i.test(css.trim()) ? css.trim() : null
  const alpha = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : Number(m[4])
  if (alpha <= 0) return null
  const h = (n: number) =>
    Math.round(Math.min(255, Math.max(0, n)))
      .toString(16)
      .padStart(2, '0')
  return `#${h(+m[1]!)}${h(+m[2]!)}${h(+m[3]!)}${alpha < 1 ? h(alpha * 255) : ''}`
}

const SKIP = new Set([
  'script',
  'style',
  'template',
  'noscript',
  'link',
  'meta',
  'head',
  'title',
  'source',
  'track',
  'br',
])
const isLottie = (el: Element) =>
  /lottie/i.test(el.tagName) ||
  el.hasAttribute('data-lottie') ||
  /\.(json|lottie)$/i.test(el.getAttribute('data-src') ?? el.getAttribute('src') ?? '')

/** how long a clip's media lasts, seconds, when the frame can tell in `wait` ms */
function mediaLength(el: HTMLMediaElement, wait = 3000): Promise<number | undefined> {
  if (Number.isFinite(el.duration) && el.duration > 0) return Promise.resolve(el.duration)
  return new Promise((resolve) => {
    const done = () =>
      resolve(Number.isFinite(el.duration) && el.duration > 0 ? el.duration : undefined)
    el.addEventListener('loadedmetadata', done, { once: true })
    el.addEventListener('error', done, { once: true })
    setTimeout(done, wait)
  })
}

/** when every picture of `doc` has loaded or failed, or `wait` ms have gone */
function picturesLoaded(doc: Document, wait = 10000): Promise<unknown> {
  const pending = Array.from(doc.images).filter((img) => !img.complete)
  return Promise.race([
    Promise.all(
      pending.map(
        (img) =>
          new Promise((resolve) => {
            img.addEventListener('load', resolve, { once: true })
            img.addEventListener('error', resolve, { once: true })
          }),
      ),
    ),
    new Promise((resolve) => setTimeout(resolve, wait)),
  ])
}

/**
 * Lays the cleaned page out as the content origin's page itself and measures it. The page
 * is sandboxed without `allow-same-origin` (an opaque origin, nothing of the app's in
 * reach) and its policy runs only our scripts, by hash: what the cleaned page holds runs
 * nothing (its scripts and handlers are gone, its own policy says `default-src 'none'`).
 * Not a frame of the page: a frame of a sandboxed page gets an origin of its own, which our
 * script could not read. The app frames the page at the composition's size.
 */
export async function measureComposition(
  html: string,
  name: string,
  notes: ImportNote[],
  doc: Document = document,
): Promise<MeasuredComposition> {
  doc.open()
  doc.write(trustedHtml(html))
  doc.close()
  const win = doc.defaultView
  if (!win) throw new Error('The composition could not be laid out.')
  const root = doc.querySelector<HTMLElement>('[data-composition-id]')
  if (!root) throw new Error('The file holds no composition.')
  await picturesLoaded(doc)
  const width = Number(root.getAttribute('data-width')) || root.offsetWidth || 1920
  const height = Number(root.getAttribute('data-height')) || root.offsetHeight || 1080
  await Promise.race([doc.fonts?.ready, new Promise((r) => setTimeout(r, 3000))])
  // the clips and their times
  const ids = new Map<Element, string>()
  let n = 0
  const idOf = (el: Element) => {
    let id = ids.get(el)
    if (!id) ids.set(el, (id = el.id || `hf-clip-${++n}`))
    return id
  }
  // media without a duration last their own length
  const lengths = new Map<Element, number>()
  await Promise.all(
    Array.from(root.querySelectorAll('video[data-start],audio[data-start]')).map(async (el) => {
      if (el.hasAttribute('data-duration')) return
      const length = await mediaLength(el as HTMLMediaElement)
      if (length) lengths.set(el, length)
    }),
  )
  const raw = clipsOf(root, idOf, lengths)
  const times = resolveClipTimes(raw)
  const keyframes = keyframesOf(doc)
  // CSS animations as computed, then stopped so every box is measured at rest
  const animations = new Map<Element, CssAnimation[]>()
  for (const el of Array.from(root.querySelectorAll('*'))) {
    const a = animationsOf(win.getComputedStyle(el))
    if (a.length) animations.set(el, a)
  }
  const still = doc.createElement('style')
  still.textContent = '*,*::before,*::after{animation:none!important;transition:none!important}'
  doc.head.append(still)
  const origin = root.getBoundingClientRect()
  const nodes: MeasuredNode[] = []
  const timeOf = (el: Element) => {
    const clip = el.closest('[data-start]')
    return clip && clip !== root ? times.get(idOf(clip)) : undefined
  }
  /** the author's own name for a node (none: the editor shows it by its content) */
  const nameOf = (el: Element) => el.id || el.getAttribute('data-name') || undefined
  const boxOf = (el: Element, style: CSSStyleDeclaration) => {
    const r = el.getBoundingClientRect()
    const m = /matrix\(([^,]+),\s*([^,]+)/.exec(style.transform)
    const rotation = m ? (Math.atan2(Number(m[2]), Number(m[1])) * 180) / Math.PI : 0
    const h = el as HTMLElement
    if (Math.abs(rotation) > 0.01 && h.offsetWidth) {
      const cx = r.left + r.width / 2 - origin.left
      const cy = r.top + r.height / 2 - origin.top
      return {
        x: cx - h.offsetWidth / 2,
        y: cy - h.offsetHeight / 2,
        width: h.offsetWidth,
        height: h.offsetHeight,
        rotation,
      }
    }
    return {
      x: r.left - origin.left,
      y: r.top - origin.top,
      width: r.width,
      height: r.height,
      rotation: 0,
    }
  }
  const visit = (el: Element, inherited: CssAnimation[]) => {
    const tag = el.tagName.toLowerCase()
    if (SKIP.has(tag)) return
    const style = win.getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden') return
    const own = animations.get(el)
    const anims = own ?? inherited
    const base = {
      name: nameOf(el),
      time: timeOf(el),
      animations: anims,
      box: boxOf(el, style),
    }
    const opacity = Number(style.opacity)
    const common = { ...base, ...(opacity < 1 ? { opacity } : {}) }
    if (isLottie(el)) {
      notes.push({ kind: 'lottie', name: base.name ?? tag })
      return
    }
    if (tag === 'canvas') {
      notes.push({ kind: 'canvas', name: base.name ?? tag })
      return
    }
    if (tag === 'img') {
      const src = el.getAttribute('src')
      if (src?.startsWith('data:')) nodes.push({ ...common, kind: 'image', src })
      return
    }
    if (tag === 'svg') {
      const svg = el.cloneNode(true) as Element
      svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
      const text = new XMLSerializer().serializeToString(svg)
      nodes.push({
        ...common,
        kind: 'image',
        src: `data:image/svg+xml;base64,${toBase64(new TextEncoder().encode(text))}`,
      })
      return
    }
    if (tag === 'video' || tag === 'audio') {
      const src =
        el.getAttribute('src') ?? el.querySelector('source[src]')?.getAttribute('src') ?? ''
      if (!src.startsWith('data:')) return
      const num = (a: string) => {
        const v = el.getAttribute(a)
        return v === null || !Number.isFinite(Number(v)) ? undefined : Number(v)
      }
      const secs = (a: string) => (num(a) === undefined ? undefined : Math.round(num(a)! * 1000))
      nodes.push({
        ...common,
        kind: tag,
        src,
        mime: /^data:([^;,]+)/.exec(src)?.[1],
        media: {
          ...(num('data-volume') !== undefined ? { volume: num('data-volume') } : {}),
          ...(secs('data-media-start') !== undefined
            ? { mediaStart: secs('data-media-start') }
            : {}),
          ...(secs('data-fade-in') !== undefined ? { fadeIn: secs('data-fade-in') } : {}),
          ...(secs('data-fade-out') !== undefined ? { fadeOut: secs('data-fade-out') } : {}),
          sound: tag === 'audio' || el.getAttribute('data-has-audio') === 'true',
          ...(el.hasAttribute('loop') ? { loop: true } : {}),
          ...(num('data-playback-rate') !== undefined ? { rate: num('data-playback-rate') } : {}),
          ...(tag === 'video' && el.hasAttribute('muted') ? { muted: true } : {}),
        },
      })
      return
    }
    // a box with a fill or an outline is a shape under whatever it holds
    const fill = el === root ? null : hexColour(style.backgroundColor)
    const border = parseFloat(style.borderTopWidth) || 0
    const stroke =
      border > 0 && style.borderTopStyle !== 'none' ? hexColour(style.borderTopColor) : null
    if (style.backgroundImage && style.backgroundImage !== 'none')
      notes.push({ kind: 'unsupported', name: base.name ?? tag, what: 'background-image' })
    if (fill || stroke)
      nodes.push({
        ...common,
        kind: 'box',
        ...(fill ? { fill } : {}),
        ...(stroke ? { stroke: { color: stroke, width: border } } : {}),
      })
    // a text block: its own text, as one text element
    const hasText = Array.from(el.childNodes).some(
      (c) => c.nodeType === 3 && (c.textContent ?? '').trim(),
    )
    if (hasText) {
      const size = parseFloat(style.fontSize) || 16
      const lh = style.lineHeight === 'normal' ? 1.2 : parseFloat(style.lineHeight) / size || 1.2
      const align =
        style.textAlign === 'end' ? 'right' : style.textAlign === 'start' ? 'left' : style.textAlign
      nodes.push({
        ...common,
        kind: 'text',
        text: ((el as HTMLElement).innerText || el.textContent || '').trim(),
        font: {
          family:
            style.fontFamily
              .split(',')[0]!
              .trim()
              .replace(/^["']|["']$/g, '') || 'Inter',
          size,
          weight: Number(style.fontWeight) || 400,
          italic: style.fontStyle === 'italic' || style.fontStyle.startsWith('oblique'),
          color: hexColour(style.color) ?? '#000000',
          align: (['left', 'center', 'right', 'justify'].includes(align)
            ? align
            : 'left') as 'left',
          lineHeight: Math.round(lh * 100) / 100,
          letterSpacing:
            style.letterSpacing === 'normal' ? 0 : parseFloat(style.letterSpacing) || 0,
        },
      })
      return
    }
    // a container's animation plays on what it holds, unless that has its own
    const pass = fill || stroke ? [] : anims
    for (const child of Array.from(el.children)) visit(child, pass)
  }
  for (const child of Array.from(root.children)) visit(child, [])
  const duration = Number(root.getAttribute('data-duration'))
  return {
    width,
    height,
    ...(duration > 0 ? { duration: Math.round(duration * 1000) } : {}),
    name: name || root.getAttribute('data-composition-id') || 'Composition',
    nodes,
    keyframes,
    notes,
  }
}

/**
 * The page's answer to the app's request (`{ type: 'gladoffice-content', html, name, notes }`,
 * taken only from the app that framed it: code/page-policy.mjs `contentReceiver`): the
 * measurements, or what went wrong, to the parent alone
 */
export async function answerParent(data: unknown): Promise<void> {
  let answer: MeasureAnswer
  try {
    const request = asMeasureRequest(data)
    if (!request) throw new Error('Not a composition to measure.')
    answer = {
      type: MEASURED,
      measured: await measureComposition(request.html, request.name, request.notes),
    }
  } catch (error) {
    answer = { type: MEASURED, error: error instanceof Error ? error.message : String(error) }
  }
  parent.postMessage(answer, '*')
}
