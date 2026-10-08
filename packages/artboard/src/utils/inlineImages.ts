// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
import type { CanvasElement, Page } from '../types'

/** base64 without FileReader, so it works in browsers, workers and Node tests */
function toBase64(bytes: Uint8Array): string {
  let bin = ''
  const CHUNK = 0x8000
  for (let i = 0; i < bytes.length; i += CHUNK)
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  return btoa(bin)
}

function mimeFor(url: string, blobType: string): string {
  if (blobType) return blobType
  const ext = url.split('?')[0].split('.').pop()?.toLowerCase()
  return ext === 'svg'
    ? 'image/svg+xml'
    : ext === 'png'
      ? 'image/png'
      : ext === 'jpg'
        ? 'image/jpeg'
        : 'image/webp'
}

/** an absolute URL on another origin (a host's own CDN), as opposed to a bundled asset */
function isCrossOrigin(url: string): boolean {
  if (!/^https?:\/\//i.test(url)) return false
  if (typeof location === 'undefined') return true
  try {
    return new URL(url).origin !== location.origin
  } catch {
    return false
  }
}

function visit(els: CanvasElement[], fn: (el: CanvasElement & { type: 'image' }) => void) {
  for (const el of els) {
    if (el.type === 'image') fn(el)
    else if (el.type === 'group') visit(el.children, fn)
  }
}

/**
 * Copy of a template/document whose image sources are all self-contained data
 * URLs, so the design survives exports, backups, offline use and redeploys
 * (bundled asset URLs carry content hashes that change). Failed fetches become
 * empty placeholder frames rather than errors, except cross-origin URLs, which
 * are kept as they are (an embedder's CDN without CORS still displays).
 */
export async function inlineTemplateImages<T extends { pages: Page[] }>(
  t: T,
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  const copy = JSON.parse(JSON.stringify(t)) as T
  const urls = new Set<string>()
  for (const p of copy.pages)
    visit(p.elements, (el) => {
      if (el.src && !el.src.startsWith('data:')) urls.add(el.src)
    })
  const resolved = new Map<string, string>()
  await Promise.all(
    [...urls].map(async (url) => {
      try {
        const res = await fetchImpl(url)
        if (!res.ok) throw new Error(`${res.status}`)
        const blob = await res.blob()
        const bytes = new Uint8Array(await blob.arrayBuffer())
        resolved.set(url, `data:${mimeFor(url, blob.type)};base64,${toBase64(bytes)}`)
      } catch (e) {
        console.warn(`[artboard] could not inline image ${url}:`, e)
        // a host's cross-origin image may simply lack CORS: keep showing it by URL.
        // A bundled asset that fails (offline, redeploy) becomes an empty frame.
        resolved.set(url, isCrossOrigin(url) ? url : '')
      }
    }),
  )
  for (const p of copy.pages)
    visit(p.elements, (el) => {
      if (el.src && !el.src.startsWith('data:')) el.src = resolved.get(el.src) ?? ''
    })
  return copy
}
