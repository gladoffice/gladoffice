// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
import type { ArtboardDocument, CanvasElement } from '../types'
import { sanitizeParagraphs } from '../text/runs'
import { validStretch } from '../utils/crop'
import { safeLinkUrl } from '../utils/links'

/**
 * .oab project files — plain JSON snapshots of the document model. Schema 2 added text
 * runs (`TextElement.paragraphs`), schema 3 `TextElement.verticalAlign` and `Page.hidden`;
 * older files read as schema 3 without change (every addition is optional).
 */

/** the schemas `parseOab` reads; it always returns the current one */
const SCHEMAS = new Set([1, 2, 3])

/** Serialize a document for saving (refreshes updatedAt). */
export function serializeDoc(doc: ArtboardDocument): string {
  return JSON.stringify({ ...doc, schema: 3, updatedAt: Date.now() }, null, 0)
}

const ELEMENT_TYPES = new Set(['text', 'image', 'shape', 'line', 'group'])

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

function isValidElement(el: unknown): boolean {
  if (typeof el !== 'object' || el === null) return false
  const e = el as Record<string, unknown>
  if (typeof e.type !== 'string' || !ELEMENT_TYPES.has(e.type)) return false
  if (
    !isFiniteNumber(e.x) ||
    !isFiniteNumber(e.y) ||
    !isFiniteNumber(e.width) ||
    !isFiniteNumber(e.height)
  ) {
    return false
  }
  if (e.type === 'group') {
    return Array.isArray(e.children) && e.children.every(isValidElement)
  }
  return true
}

const KINDS = new Set(['deck', 'site', 'app', 'design'])
const EFFECTS = new Set([
  'fade',
  'fly-left',
  'fly-right',
  'fly-up',
  'fly-down',
  'zoom',
  'wipe',
  'typewriter',
])
const TRANSITIONS = new Set(['fade', 'push', 'zoom', 'wipe', 'split'])
const VERTICAL_ALIGN = new Set(['top', 'middle', 'bottom'])
/** a shape path: SVG path commands and numbers only, and not too long */
const PATH = /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\-\s]{1,20000}$/

/** Optional fields (links, animations, long pages, text runs) are dropped when malformed or unsafe,
 * so a hand-edited or hostile file still opens but cannot smuggle in a script link. */
function sanitizeExtras(doc: ArtboardDocument) {
  const raw = doc as unknown as Record<string, unknown>
  if (raw.kind !== undefined && !KINDS.has(raw.kind as string)) delete raw.kind
  const visit = (els: CanvasElement[]) => {
    for (const el of els) {
      const link = el.link as Record<string, unknown> | undefined
      if (link !== undefined) {
        const ok =
          typeof link === 'object' &&
          link !== null &&
          (typeof link.page === 'string' || safeLinkUrl(link.url) !== null)
        if (!ok) delete el.link
      }
      const a = el.animation as unknown as Record<string, unknown> | undefined
      if (a !== undefined) {
        const ok =
          typeof a === 'object' &&
          a !== null &&
          EFFECTS.has(a.effect as string) &&
          isFiniteNumber(a.duration) &&
          isFiniteNumber(a.delay) &&
          isFiniteNumber(a.order) &&
          (a.trigger === 'auto' || a.trigger === 'click')
        if (!ok) delete el.animation
      }
      if (el.type === 'text') {
        sanitizeParagraphs(el)
        if (el.verticalAlign !== undefined && !VERTICAL_ALIGN.has(el.verticalAlign))
          delete el.verticalAlign
      }
      if (el.type === 'image' && el.stretch !== undefined && !validStretch(el.stretch))
        delete el.stretch
      if (el.type === 'shape') {
        if (el.path !== undefined && !(typeof el.path === 'string' && PATH.test(el.path)))
          delete el.path
        if (el.fillRule !== undefined && el.fillRule !== 'evenodd') delete el.fillRule
      }
      if (el.type === 'group') visit(el.children)
    }
  }
  for (const page of doc.pages) {
    const p = page as unknown as Record<string, unknown>
    if (
      p.height !== undefined &&
      !(isFiniteNumber(p.height) && p.height >= 50 && p.height <= 50000)
    )
      delete p.height
    if (p.name !== undefined && typeof p.name !== 'string') delete p.name
    if (p.notes !== undefined && typeof p.notes !== 'string') delete p.notes
    if (p.hidden !== undefined && typeof p.hidden !== 'boolean') delete p.hidden
    const tr = p.transition as Record<string, unknown> | undefined
    if (
      tr !== undefined &&
      !(tr && TRANSITIONS.has(tr.effect as string) && isFiniteNumber(tr.duration))
    )
      delete p.transition
    visit(page.elements)
  }
}

/** Parse + validate an .oab file. Throws on anything malformed. */
export function parseOab(text: string): ArtboardDocument {
  const fail = (): never => {
    throw new Error('Not a valid .oab design file')
  }

  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    fail()
  }

  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) fail()
  const d = raw as Record<string, unknown>

  if (!SCHEMAS.has(d.schema as number)) fail()
  if (typeof d.name !== 'string') fail()
  if (!isFiniteNumber(d.width) || d.width <= 0) fail()
  if (!isFiniteNumber(d.height) || d.height <= 0) fail()
  if (!Array.isArray(d.pages) || d.pages.length === 0) fail()

  for (const p of d.pages as unknown[]) {
    if (typeof p !== 'object' || p === null) fail()
    const pg = p as Record<string, unknown>
    if (typeof pg.id !== 'string') fail()
    const bg = pg.background
    if (typeof bg !== 'string' && (typeof bg !== 'object' || bg === null)) fail()
    if (!Array.isArray(pg.elements)) fail()
    if (!(pg.elements as unknown[]).every(isValidElement)) fail()
  }

  const now = Date.now()
  const doc = raw as ArtboardDocument
  sanitizeExtras(doc)
  return {
    ...doc,
    schema: 3,
    createdAt: isFiniteNumber(d.createdAt) ? d.createdAt : now,
    updatedAt: isFiniteNumber(d.updatedAt) ? d.updatedAt : now,
  }
}

interface TauriGlobals {
  dialog: { save(opts: { defaultPath?: string }): Promise<string | null> }
  fs: { writeFile(path: string, data: Uint8Array): Promise<void> }
}

function tauri(): TauriGlobals | null {
  return (window as { __TAURI__?: TauriGlobals }).__TAURI__ ?? null
}

/**
 * Save a blob: native save dialog inside the Tauri desktop app, plain anchor
 * download in browsers.
 */
export function downloadBlob(blob: Blob, filename: string): void {
  const t = tauri()
  if (t) {
    void (async () => {
      const path = await t.dialog.save({ defaultPath: filename })
      if (!path) return
      const buf = new Uint8Array(await blob.arrayBuffer())
      await t.fs.writeFile(path, buf)
    })()
    return
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Strip filesystem-hostile characters; never returns an empty name. */
export function safeFileName(name: string): string {
  const cleaned = name.replace(/[/\\?%*:|"<>]/g, '').trim()
  return cleaned || 'design'
}
