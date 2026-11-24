// SPDX-License-Identifier: Apache-2.0
// Importing a HyperFrames composition (docs/spec/video.md, 5, Import), the DOM half. The file
// is untrusted: its page is cleaned (everything active taken out with ./contract.ts's lists,
// its own files as data URLs, every other address dropped), laid out in a frame that runs
// no script (`sandbox` without `allow-scripts`, and a CSP of `default-src 'none'`), measured,
// and read as a video document of one scene (./read.ts); none of its markup reaches the app.
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { toBase64 } from '@gladoffice/platform/base64'
import type { ArtboardDocument } from '../../types'
import {
  compositionDocument,
  clipsOf,
  compositionFiles,
  resolveClipTimes,
  type CssAnimation,
  type CssKeyframe,
  type ImportNote,
  type MeasuredComposition,
  type MeasuredNode,
} from './read'
import {
  ADDRESS_ATTRIBUTES,
  cssAddresses,
  hasScheme,
  stripActive,
  withoutImports,
} from './contract'

/** the frame's policy: inline styles and the file's own pictures, media and fonts only */
export const IMPORT_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src blob: data:; media-src blob: data:; font-src data:"

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  ogv: 'video/ogg',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  flac: 'audio/flac',
  weba: 'audio/webm',
  woff2: 'font/woff2',
  woff: 'font/woff',
  ttf: 'font/ttf',
  otf: 'font/otf',
  json: 'application/json',
  css: 'text/css',
}
const mimeOf = (path: string) =>
  MIME[path.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream'

/** a relative address normalised against the page (`./a/../b.png` → `b.png`) */
function normalise(url: string): string {
  const parts: string[] = []
  for (const p of url.split(/[?#]/)[0]!.split('/')) {
    if (p === '' || p === '.') continue
    if (p === '..') parts.pop()
    else parts.push(decodeURIComponent(p))
  }
  return parts.join('/')
}

const SCRIPTED = /gsap|__timelines|anime|lottie|three/i
/** the data URLs a composition may keep: pictures, sounds, videos and fonts */
const DATA_KEPT = /^data:(?:image|audio|video|font)\//i

/**
 * The page cleaned for measuring: no script, frame, base or event attribute; the file's
 * own files as data URLs; any other address (a remote one) removed and counted
 */
export function cleanComposition(
  html: string,
  files: Map<string, Uint8Array>,
): { html: string; notes: ImportNote[] } {
  const notes: ImportNote[] = []
  const doc = new DOMParser().parseFromString(trustedHtml(html), 'text/html')
  const urls = new Map<string, string>()
  let remote = 0
  const local = (url: string): string | null => {
    const u = url.trim()
    if (DATA_KEPT.test(u)) return u
    if (hasScheme(u)) return null
    const path = normalise(u)
    const bytes = files.get(path)
    if (!bytes) return null
    let data = urls.get(path)
    if (!data) urls.set(path, (data = `data:${mimeOf(path)};base64,${toBase64(bytes)}`))
    return data
  }
  const cssUrls = (css: string) => {
    const { css: kept, count } = withoutImports(css)
    remote += count
    return cssAddresses(kept, (url) => {
      if (url.startsWith('#')) return url
      const data = local(url)
      if (!data) remote++
      return data
    })
  }
  const scripts = Array.from(doc.querySelectorAll('script'))
  if (scripts.length)
    notes.push({
      kind: 'script',
      gsap: scripts.some((s) =>
        SCRIPTED.test((s.getAttribute('src') ?? '') + (s.textContent ?? '')),
      ),
    })
  // a declarative shadow root (`<template shadowrootmode>`) would come back when the frame parses
  stripActive(doc)
  // a style sheet of the file's own is inlined; any other is dropped
  for (const link of Array.from(doc.querySelectorAll('link'))) {
    const href = link.getAttribute('href') ?? ''
    const bytes = /stylesheet/i.test(link.getAttribute('rel') ?? '')
      ? files.get(normalise(href))
      : undefined
    if (bytes) {
      const style = doc.createElement('style')
      style.textContent = new TextDecoder().decode(bytes)
      link.replaceWith(style)
    } else {
      if (href && !href.startsWith('data:')) remote++
      link.remove()
    }
  }
  for (const style of Array.from(doc.querySelectorAll('style')))
    style.textContent = cssUrls(style.textContent ?? '')
  for (const el of Array.from(doc.querySelectorAll('*'))) {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase()
      if (name === 'style') el.setAttribute('style', cssUrls(attr.value))
      else if (ADDRESS_ATTRIBUTES.includes(name)) {
        // a link's own address loads nothing; only pictures, media and fonts are kept
        if ((name === 'href' || name === 'xlink:href') && el.localName === 'a') {
          el.removeAttribute(attr.name)
          continue
        }
        const data = local(attr.value)
        if (data) el.setAttribute(attr.name, data)
        else {
          if (attr.value && !attr.value.startsWith('#')) remote++
          el.removeAttribute(attr.name)
        }
      }
    }
  }
  if (remote) notes.push({ kind: 'remote', count: remote })
  const meta = doc.createElement('meta')
  meta.setAttribute('http-equiv', 'Content-Security-Policy')
  meta.setAttribute('content', IMPORT_CSP)
  doc.head.prepend(meta)
  return { html: `<!doctype html>\n${doc.documentElement.outerHTML}`, notes }
}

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

/** lays the cleaned page out in a script-less frame and measures it */
async function measure(
  html: string,
  name: string,
  notes: ImportNote[],
): Promise<MeasuredComposition> {
  const frame = document.createElement('iframe')
  // no `allow-scripts`: nothing in the page runs; same origin so the editor can measure it
  frame.setAttribute('sandbox', 'allow-same-origin')
  frame.setAttribute('aria-hidden', 'true')
  frame.tabIndex = -1
  frame.style.cssText =
    'position:fixed;left:-100000px;top:0;width:1920px;height:1080px;border:0;visibility:hidden;pointer-events:none'
  const loaded = new Promise<void>((resolve) =>
    frame.addEventListener('load', () => resolve(), { once: true }),
  )
  frame.srcdoc = trustedHtml(html)
  document.body.append(frame)
  try {
    await Promise.race([loaded, new Promise((r) => setTimeout(r, 10000))])
    const doc = frame.contentDocument
    const win = frame.contentWindow
    if (!doc || !win) throw new Error('The composition could not be laid out.')
    const root = doc.querySelector<HTMLElement>('[data-composition-id]')
    if (!root) throw new Error('The file holds no composition.')
    const width = Number(root.getAttribute('data-width')) || root.offsetWidth || 1920
    const height = Number(root.getAttribute('data-height')) || root.offsetHeight || 1080
    frame.style.width = `${width}px`
    frame.style.height = `${height}px`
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
          style.textAlign === 'end'
            ? 'right'
            : style.textAlign === 'start'
              ? 'left'
              : style.textAlign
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
  } finally {
    frame.remove()
  }
}

/**
 * A HyperFrames composition (an `.html` file, or a `.zip` holding one) as a video document
 * of one scene, with what it left out
 */
export async function importHyperFrames(
  file: Blob & { name?: string },
): Promise<{ doc: ArtboardDocument; notes: ImportNote[] }> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const found = compositionFiles(bytes)
  if (!found) throw new Error('The file holds no HyperFrames composition.')
  const clean = cleanComposition(found.html, found.files)
  const name = (file.name ?? 'Composition').replace(/\.(zip|html?)$/i, '')
  return compositionDocument(await measure(clean.html, name, clean.notes))
}
