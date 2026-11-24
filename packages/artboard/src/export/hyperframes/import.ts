// SPDX-License-Identifier: Apache-2.0
// Importing a HyperFrames composition (docs/spec/video.md, 5, Import), the app's half. The
// file is untrusted: its page is cleaned (everything active taken out with ./contract.ts's
// lists, its own files as data URLs, every other address dropped), sent to the content
// origin's `measure-hyperframes` page, which lays it out in a frame that runs no script
// (./measure.ts), and the plain measurements it sends back, once checked
// (./measure-protocol.ts), read as a video document of one scene (./read.ts). Nothing of
// the file is laid out on the app's origin, and none of its markup reaches the app.
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { toBase64 } from '@gladoffice/platform/base64'
import { CONTENT_SANDBOX, contentUrl, sendWhenReady } from '@gladoffice/ui/content-frame'
import type { ArtboardDocument } from '../../types'
import {
  compositionDocument,
  compositionFiles,
  type ImportNote,
  type MeasuredComposition,
} from './read'
import {
  ADDRESS_ATTRIBUTES,
  cssAddresses,
  hasScheme,
  stripActive,
  withoutImports,
} from './contract'
import { MEASURED, asMeasured, type MeasureRequest } from './measure-protocol'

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
): { html: string; notes: ImportNote[]; width: number; height: number } {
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
  // the size the measuring page is framed at (its viewport): the root's, else full HD
  const root = doc.querySelector('[data-composition-id]')
  const size = (name: string, fallback: number) => {
    const n = Number(root?.getAttribute(name))
    return n > 0 && n <= 16384 ? n : fallback
  }
  return {
    html: `<!doctype html>\n${doc.documentElement.outerHTML}`,
    notes,
    width: size('data-width', 1920),
    height: size('data-height', 1080),
  }
}

/** how long the content origin may take to lay out and measure a composition, ms */
const MEASURE_WAIT = 30_000

/**
 * The cleaned page measured on the content origin: a hidden frame of its
 * `measure-hyperframes` page, at the composition's size, gets the request once it says it
 * is ready; only that frame's answer (origin `null`) is taken, and only after every field is checked. The frame is
 * removed when the answer, an error or the time limit comes.
 */
function measure(
  request: MeasureRequest,
  size: { width: number; height: number },
): Promise<MeasuredComposition> {
  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', CONTENT_SANDBOX['measure-hyperframes'])
  frame.setAttribute('aria-hidden', 'true')
  frame.tabIndex = -1
  frame.style.cssText =
    'position:fixed;left:-100000px;top:0;border:0;visibility:hidden;pointer-events:none'
  frame.style.width = `${size.width}px`
  frame.style.height = `${size.height}px`
  let stop = () => {}
  return new Promise<MeasuredComposition>((resolve, reject) => {
    const answer = (event: MessageEvent) => {
      if (event.source !== frame.contentWindow || event.origin !== 'null') return
      const data = event.data as { type?: unknown; measured?: unknown; error?: unknown } | null
      if (data?.type !== MEASURED) return
      const measured = asMeasured(data.measured)
      if (measured) resolve(measured)
      else
        reject(
          new Error(
            typeof data.error === 'string' ? data.error : 'The composition could not be measured.',
          ),
        )
    }
    const timer = setTimeout(
      () => reject(new Error('The composition could not be laid out.')),
      MEASURE_WAIT,
    )
    const unready = sendWhenReady(frame, { ...request })
    addEventListener('message', answer)
    stop = () => {
      clearTimeout(timer)
      unready()
      removeEventListener('message', answer)
      frame.remove()
    }
    frame.src = contentUrl('measure-hyperframes')
    document.body.append(frame)
  }).finally(() => stop())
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
  return compositionDocument(await measure({ html: clean.html, name, notes: clean.notes }, clean))
}
