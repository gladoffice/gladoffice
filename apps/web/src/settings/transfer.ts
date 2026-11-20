// SPDX-License-Identifier: Apache-2.0
/**
 * Export settings and Import settings (docs/spec/shell.md, Settings › Back up): one small
 * JSON file of the keys `transfer-keys.ts` lists, by category, or a zip with it and the
 * documents stored in this browser. Loaded with the Settings dialog only.
 */
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import type { OfficeFile } from '@gladoffice/platform'
import {
  CATEGORIES,
  localCategory,
  STORED_KEYS,
  storedCategory,
  type Category,
} from './transfer-keys'

export const FORMAT = 1
const FORMAT_FIELD = 'gladoffice-settings'

interface CategoryData {
  /** localStorage keys and their values */
  local?: Record<string, string>
  /** the platform's settings store */
  stored?: Record<string, unknown>
  /** the desktop app's update setting */
  updateMode?: string
}
/** a recent file named for the reader's record: nothing is restored from it */
export interface RecentName {
  name: string
  mimeType: string
  size: number
  lastModified: number
}
export interface SettingsFile {
  [FORMAT_FIELD]: typeof FORMAT
  exported: string
  version: string
  categories: Partial<Record<Category, CategoryData>>
  recent?: RecentName[]
}
/** the documents of a backup zip */
export interface Documents {
  files: OfficeFile[]
  recovery: OfficeFile[]
}

/** What the export and the import reach, which the tests replace. */
export interface TransferHost {
  local: Storage
  settings: {
    get<T>(key: string, fallback: T): Promise<T>
    set<T>(key: string, value: T): Promise<void>
  }
  /** the desktop app's update setting; none in a browser */
  updates?: { get(): Promise<string>; set(mode: string): Promise<unknown> }
  recentFiles(): Promise<OfficeFile[]>
  recovery(): Promise<OfficeFile[]>
  /** adds a document to the recent files (under a new id) */
  addFile(file: OfficeFile): Promise<unknown>
  /** stores a recovery copy under its id */
  putRecovery(file: OfficeFile): Promise<unknown>
  /** whether a document with this id is stored (a recent file or a recovery copy) */
  hasDocument(id: string): Promise<boolean>
  newId(): string
}

/** Everything this browser keeps that Export settings carries. */
export async function collectSettings(
  host: TransferHost,
  options: { recent: boolean; version: string; now?: Date },
): Promise<SettingsFile> {
  const categories: SettingsFile['categories'] = {}
  const entry = (category: Category) => (categories[category] ??= {})
  for (let i = 0; i < host.local.length; i++) {
    const key = host.local.key(i)
    const category = key === null ? undefined : localCategory(key)
    const value = key === null ? null : host.local.getItem(key)
    if (category && value !== null) (entry(category).local ??= {})[key!] = value
  }
  for (const [category, keys] of Object.entries(STORED_KEYS) as [Category, string[]][])
    for (const key of keys) {
      const value = await host.settings.get<unknown>(key, undefined)
      if (value !== undefined && value !== null) (entry(category).stored ??= {})[key] = value
    }
  if (host.updates) entry('updates').updateMode = await host.updates.get()
  const file: SettingsFile = {
    [FORMAT_FIELD]: FORMAT,
    exported: (options.now ?? new Date()).toISOString(),
    version: options.version,
    categories,
  }
  if (options.recent)
    file.recent = (await host.recentFiles()).map((recent) => ({
      name: recent.name,
      mimeType: recent.mimeType,
      size: recent.bytes.byteLength,
      lastModified: recent.lastModified,
    }))
  return file
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * A settings file read back, with only the keys each category may hold (a key never
 * exported, or one of another category, is dropped); undefined when it is not one.
 */
export function parseSettings(value: unknown): SettingsFile | undefined {
  if (!isRecord(value) || value[FORMAT_FIELD] !== FORMAT || !isRecord(value.categories))
    return undefined
  const categories: SettingsFile['categories'] = {}
  for (const [name, data] of Object.entries(value.categories)) {
    if (!(CATEGORIES as readonly string[]).includes(name) || !isRecord(data)) return undefined
    const category = name as Category
    const clean: CategoryData = {}
    if (data.local !== undefined) {
      if (!isRecord(data.local)) return undefined
      for (const [key, text] of Object.entries(data.local))
        if (typeof text === 'string' && localCategory(key) === category)
          (clean.local ??= {})[key] = text
    }
    if (data.stored !== undefined) {
      if (!isRecord(data.stored)) return undefined
      for (const [key, stored] of Object.entries(data.stored))
        if (storedCategory(key) === category) (clean.stored ??= {})[key] = stored
    }
    if (category === 'updates' && ['auto', 'notify', 'off'].includes(String(data.updateMode)))
      clean.updateMode = String(data.updateMode)
    categories[category] = clean
  }
  const recent = Array.isArray(value.recent)
    ? value.recent.filter(
        (item): item is RecentName => isRecord(item) && typeof item.name === 'string',
      )
    : undefined
  return {
    [FORMAT_FIELD]: FORMAT,
    exported: typeof value.exported === 'string' ? value.exported : '',
    version: typeof value.version === 'string' ? value.version : '',
    categories,
    ...(recent ? { recent } : {}),
  }
}

/**
 * Replaces the settings of `chosen` categories with the file's: in each, the current keys
 * go and the file's come in.
 */
export async function applySettings(
  host: TransferHost,
  file: SettingsFile,
  chosen: readonly Category[],
): Promise<void> {
  for (const category of chosen) {
    const data = file.categories[category] ?? {}
    const current: string[] = []
    for (let i = 0; i < host.local.length; i++) {
      const key = host.local.key(i)
      if (key !== null && localCategory(key) === category) current.push(key)
    }
    for (const key of current) host.local.removeItem(key)
    for (const [key, value] of Object.entries(data.local ?? {}))
      if (localCategory(key) === category) host.local.setItem(key, value)
    for (const key of STORED_KEYS[category] ?? [])
      await host.settings.set(key, data.stored?.[key] ?? null)
    if (category === 'updates' && data.updateMode && host.updates)
      await host.updates.set(data.updateMode)
  }
}

/** the documents a backup carries, and about how many bytes */
export async function collectDocuments(host: TransferHost): Promise<Documents & { bytes: number }> {
  const [files, recovery] = await Promise.all([host.recentFiles(), host.recovery()])
  const bytes = [...files, ...recovery].reduce((sum, file) => sum + file.bytes.byteLength, 0)
  return { files, recovery, bytes }
}

const FOLDERS = { files: 'documents/files/', recovery: 'documents/recovery/' } as const

/** The backup zip: `settings.json` and each document as its bytes and its metadata. */
export function backupZip(settings: SettingsFile, documents: Documents): Uint8Array {
  const entries: Record<string, Uint8Array> = {
    'settings.json': strToU8(JSON.stringify(settings, null, 2)),
  }
  for (const part of ['files', 'recovery'] as const)
    documents[part].forEach((file, index) => {
      const { bytes, ...meta } = file
      entries[`${FOLDERS[part]}${index}.json`] = strToU8(JSON.stringify(meta))
      entries[`${FOLDERS[part]}${index}.bin`] = bytes
    })
  return zipSync(entries)
}

/** What an import file holds; undefined when it is not a GladOffice settings file. */
export function readBackup(
  bytes: Uint8Array,
): { settings: SettingsFile; documents: Documents } | undefined {
  try {
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
      const entries = unzipSync(bytes)
      const json = entries['settings.json']
      const settings = json && parseSettings(JSON.parse(strFromU8(json)))
      if (!settings) return undefined
      const documents: Documents = { files: [], recovery: [] }
      for (const part of ['files', 'recovery'] as const)
        for (const [path, data] of Object.entries(entries)) {
          if (!path.startsWith(FOLDERS[part]) || !path.endsWith('.json')) continue
          const meta: unknown = JSON.parse(strFromU8(data))
          const content = entries[path.replace(/\.json$/, '.bin')]
          if (
            !isRecord(meta) ||
            !content ||
            typeof meta.id !== 'string' ||
            typeof meta.name !== 'string'
          )
            return undefined
          documents[part].push({
            id: meta.id,
            name: meta.name,
            mimeType: typeof meta.mimeType === 'string' ? meta.mimeType : '',
            lastModified: typeof meta.lastModified === 'number' ? meta.lastModified : Date.now(),
            bytes: content,
          })
        }
      return { settings, documents }
    }
    const settings = parseSettings(JSON.parse(strFromU8(bytes)))
    return settings && { settings, documents: { files: [], recovery: [] } }
  } catch {
    return undefined
  }
}

/** "report.docx" restored beside a stored one: "report (restored).docx" */
export function restoredName(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? `${name.slice(0, dot)} (restored)${name.slice(dot)}` : `${name} (restored)`
}

/**
 * Adds a backup's documents to the recent files and the recovery copies; one whose id is
 * already stored is kept beside it, under a new id and a " (restored)" name.
 */
export async function restoreDocuments(host: TransferHost, documents: Documents): Promise<number> {
  const beside = async (file: OfficeFile) =>
    (await host.hasDocument(file.id))
      ? { ...file, id: host.newId(), name: restoredName(file.name) }
      : file
  for (const file of documents.files) await host.addFile(await beside(file))
  for (const file of documents.recovery) await host.putRecovery(await beside(file))
  return documents.files.length + documents.recovery.length
}

/** the file name of an export made on `date` */
export const exportName = (date: Date, zip: boolean): string =>
  `gladoffice-${zip ? 'backup' : 'settings'}-${date.toISOString().slice(0, 10)}.${zip ? 'zip' : 'json'}`
