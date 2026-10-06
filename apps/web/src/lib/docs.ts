import { del, get, keys, set } from 'idb-keyval'
import type { ArtboardDocument } from '@artboard/editor'
import { createDocument, tr, useLocaleStore } from '@artboard/editor'

/** Build a fresh editable document from a template (deep-cloned, new ids). */
export { docFromTemplate } from '@artboard/editor'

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
  void requestPersistentStorage()
}

// ───────────────────────────── durability

let persistAsked = false

/**
 * Ask the browser to exempt our storage from automatic eviction. Browsers may
 * clear "best-effort" site data under storage pressure — persisted data is
 * only removed when the user clears it. Asked once per session, silently.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  if (persistAsked || typeof navigator === 'undefined' || !navigator.storage?.persist) return false
  persistAsked = true
  try {
    if (await navigator.storage.persisted()) return true
    return await navigator.storage.persist()
  } catch {
    return false
  }
}

// ───────────────────────────── manage

/** Same design under a new id — "Copy of …" */
export async function duplicateDoc(doc: ArtboardDocument, name: string): Promise<ArtboardDocument> {
  const now = Date.now()
  const copy: ArtboardDocument = {
    ...(JSON.parse(JSON.stringify(doc)) as ArtboardDocument),
    id: newBlankDoc(doc.width, doc.height).id,
    name,
    createdAt: now,
    updatedAt: now,
  }
  await saveDoc(copy)
  return copy
}

export async function renameDocById(id: string, name: string): Promise<void> {
  const doc = await getDoc(id)
  if (!doc) return
  await saveDoc({ ...doc, name, updatedAt: Date.now() })
}

// ───────────────────────────── backup

const BACKUP_KIND = 'artboard-backup'
const LAST_BACKUP_KEY = 'oab:last-backup'

interface BackupFile {
  kind: typeof BACKUP_KIND
  version: 1
  exportedAt: number
  documents: ArtboardDocument[]
}

/** Every design in one file, for safekeeping or moving to another browser. */
export async function exportBackup(): Promise<{ blob: Blob; count: number }> {
  const documents = await listDocs()
  const file: BackupFile = { kind: BACKUP_KIND, version: 1, exportedAt: Date.now(), documents }
  try {
    localStorage.setItem(LAST_BACKUP_KEY, String(Date.now()))
  } catch {
    /* private mode */
  }
  return {
    blob: new Blob([JSON.stringify(file)], { type: 'application/json' }),
    count: documents.length,
  }
}

/**
 * Restore a backup. Designs already here (same id) are kept when they are
 * newer than the backup's copy, so restoring never loses recent work.
 */
export async function importBackup(text: string): Promise<{ added: number; skipped: number }> {
  const data = JSON.parse(text) as Partial<BackupFile>
  if (data.kind !== BACKUP_KIND || !Array.isArray(data.documents)) {
    throw new Error(tr('This is not an Artboard backup file.'))
  }
  let added = 0
  let skipped = 0
  for (const doc of data.documents) {
    if (!doc?.id || !Array.isArray(doc.pages)) continue
    const existing = await getDoc(doc.id)
    if (existing && existing.updatedAt >= doc.updatedAt) {
      skipped++
      continue
    }
    await set(PREFIX + doc.id, doc)
    added++
  }
  return { added, skipped }
}

/** Days since the last backup (null = never). */
export function daysSinceBackup(): number | null {
  try {
    const v = localStorage.getItem(LAST_BACKUP_KEY)
    if (!v) return null
    return Math.floor((Date.now() - Number(v)) / 86_400_000)
  } catch {
    return null
  }
}

const SNOOZE_KEY = 'oab:backup-snooze'

export function snoozeBackupReminder(days = 14) {
  try {
    localStorage.setItem(SNOOZE_KEY, String(Date.now() + days * 86_400_000))
  } catch {
    /* ignore */
  }
}

/** Remind when there is real work and no backup in two weeks (unless snoozed). */
export function shouldRemindBackup(docCount: number): boolean {
  if (docCount < 3) return false
  try {
    if (Number(localStorage.getItem(SNOOZE_KEY) ?? 0) > Date.now()) return false
  } catch {
    return false
  }
  const days = daysSinceBackup()
  return days === null || days >= 14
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
