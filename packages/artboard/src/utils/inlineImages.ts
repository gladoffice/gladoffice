// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import type { CanvasElement, Page } from '../types'
import { toBase64 } from '@gladoffice/platform/base64'
import {
  forEachModelSource,
  modelRefId,
  type ModelSource,
} from '../template-rules/model-sources.mjs'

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

/** a picture source: an image's `src`, a page background's or a picture or texture fill's */
type Source = { src: string }

/**
 * Calls `fn` with every picture source: images, page backgrounds and shape fills
 * (template-rules/picture-sources.mjs), and `drop` to remove a background
 * or fill whose picture failed.
 */
function visit(pages: Page[], fn: (source: Source, drop?: () => void) => void) {
  const els = (list: CanvasElement[]) => {
    for (const el of list) {
      if (el.type === 'image') fn(el)
      if (el.type === 'shape' && el.fillImage) {
        const shape = el
        fn(el.fillImage, () => delete shape.fillImage)
      }
      if (el.type === 'group') els(el.children)
    }
  }
  for (const p of pages) {
    if (p.backgroundImage) fn(p.backgroundImage, () => delete p.backgroundImage)
    els(p.elements)
  }
}

/**
 * Copy of a template/document whose picture sources (images, page backgrounds, picture
 * and texture fills) are all self-contained data URLs, so the design survives exports,
 * backups, offline use and redeploys (bundled asset URLs carry content hashes that
 * change). Failed fetches become empty placeholder frames rather than errors, and a
 * background or fill that failed is dropped, except cross-origin URLs, which are kept as
 * they are (an embedder's CDN without CORS still displays).
 */
export async function inlineTemplateImages<T extends { pages: Page[] }>(
  t: T,
  fetchImpl: typeof fetch = fetch,
  /** told once, with every source that could not be fetched, when there are some */
  missing?: (urls: string[]) => void,
): Promise<T> {
  const copy = JSON.parse(JSON.stringify(t)) as T
  const urls = new Set<string>()
  visit(copy.pages, (source) => {
    if (source.src && !source.src.startsWith('data:')) urls.add(source.src)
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
  const failed = [...urls].filter((url) => !resolved.get(url)?.startsWith('data:'))
  if (failed.length) missing?.(failed)
  visit(copy.pages, (source, drop) => {
    if (!source.src || source.src.startsWith('data:')) return
    source.src = resolved.get(source.src) ?? ''
    if (!source.src) drop?.()
  })
  await inlineLibraryModels(copy, fetchImpl, missing)
  return copy
}

/**
 * The template with page `n`'s pictures inlined (`inlineTemplateImages`), the other pages
 * as they are: one template page going into a document (Add this page, Use this layout, the
 * New slide menu and the agent's `templatePage`), which waits only for its own pictures.
 */
export async function inlineTemplatePage<T extends { pages: Page[] }>(
  t: T,
  n: number,
  fetchImpl: typeof fetch = fetch,
  missing?: (urls: string[]) => void,
): Promise<T> {
  if (!t.pages[n]) return t
  const [page] = (await inlineTemplateImages({ pages: [t.pages[n]] }, fetchImpl, missing)).pages
  return { ...t, pages: t.pages.map((p, i) => (i === n ? page! : p)) }
}

/**
 * The template's library models (`model:<id>`: a model fly-through's, a space object's or a 3D
 * model element's `src`) fetched from our own origin and embedded as GLB data URLs
 * (docs/spec/fly-through.md, 4.1, Library models in templates); a model that cannot be
 * loaded is taken out
 */
async function inlineLibraryModels(
  t: { flyThrough?: unknown; pages: Page[] },
  fetchImpl: typeof fetch,
  missing?: (urls: string[]) => void,
): Promise<void> {
  const sources: ModelSource[] = []
  forEachModelSource(t, (source) => {
    if (modelRefId(source.holder.src) !== undefined) sources.push(source)
  })
  if (!sources.length) return
  const { modelUrl } = await import('@gladoffice/model-library/files')
  const loaded = new Map<string, Promise<string>>()
  const glb = (url: string) => {
    let got = loaded.get(url)
    if (!got) {
      got = fetchImpl(url)
        .then(async (res) => {
          if (!res.ok) throw new Error(`${res.status}`)
          const bytes = new Uint8Array(await res.arrayBuffer())
          return `data:model/gltf-binary;base64,${toBase64(bytes)}`
        })
        .catch((e) => {
          console.warn(`[artboard] could not load the library model ${url}:`, e)
          return ''
        })
      loaded.set(url, got)
    }
    return got
  }
  const failed: string[] = []
  await Promise.all(
    sources.map(async (source) => {
      const url = modelUrl({ file: `models/${modelRefId(source.holder.src)}.glb` })
      const src = await glb(url)
      if (src) source.holder.src = src
      else {
        failed.push(url)
        source.remove()
      }
    }),
  )
  if (failed.length) missing?.([...new Set(failed)])
}
