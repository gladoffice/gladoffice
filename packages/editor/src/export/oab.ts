import type { ArtboardDocument } from '../types'

/**
 * .oab project files — plain JSON snapshots of the document model.
 */

/** Serialize a document for saving (refreshes updatedAt). */
export function serializeDoc(doc: ArtboardDocument): string {
  return JSON.stringify({ ...doc, updatedAt: Date.now() }, null, 0)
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

/** Parse + validate an .oab file. Throws on anything malformed. */
export function parseOab(text: string): ArtboardDocument {
  const fail = (): never => {
    throw new Error('Not a valid Artboard file')
  }

  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    fail()
  }

  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) fail()
  const d = raw as Record<string, unknown>

  if (d.schema !== 1) fail()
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
  return {
    ...doc,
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
