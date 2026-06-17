import { del, get, keys, set } from 'idb-keyval'
import type { ArtboardDocument } from 'artboard'
import { createDocument, tr, useLocaleStore } from 'artboard'

/** Build a fresh editable document from a template (deep-cloned, new ids). */
export { docFromTemplate } from 'artboard'

const PREFIX = 'oab:doc:'

export async function listDocs(): Promise<ArtboardDocument[]> {
  const allKeys = (await keys()) as string[]
  const docKeys = allKeys.filter((k) => typeof k === 'string' && k.startsWith(PREFIX))
  const docs = await Promise.all(docKeys.map((k) => get<ArtboardDocument>(k)))
  return docs.filter((d): d is ArtboardDocument => !!d).sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function getDoc(id: string): Promise<ArtboardDocument | undefined> {
  return get<ArtboardDocument>(PREFIX + id)
}

export async function saveDoc(doc: ArtboardDocument): Promise<void> {
  await set(PREFIX + doc.id, doc)
}

export async function deleteDoc(id: string): Promise<void> {
  await del(PREFIX + id)
}

export function newBlankDoc(width: number, height: number, name?: string): ArtboardDocument {
  return createDocument({ width, height, name })
}

/** Locale-aware "x ago" label (reads the current locale; non-reactive). */
export function relativeTime(ts: number): string {
  const { locale } = useLocaleStore.getState()
  const diff = Date.now() - ts
  const m = Math.floor(diff / 60000)
  if (m < 1) return tr('just now')
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'always', style: 'narrow' })
  if (m < 60) return rtf.format(-m, 'minute')
  const h = Math.floor(m / 60)
  if (h < 24) return rtf.format(-h, 'hour')
  const d = Math.floor(h / 24)
  if (d < 30) return rtf.format(-d, 'day')
  return new Date(ts).toLocaleDateString(locale)
}
