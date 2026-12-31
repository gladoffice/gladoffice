// SPDX-License-Identifier: Apache-2.0
/**
 * Export settings and Import settings (docs/spec/shell.md, Settings › Back up): one small
 * JSON file of the keys `transfer-keys.ts` lists, by category, or a zip with it and the
 * documents stored in this browser. Loaded with the Settings dialog only.
 */
import { strFromU8, strToU8, Zip, ZipDeflate } from 'fflate'
import type { OfficeFile, RecentFile } from '@gladoffice/platform'
import { unzipCapped } from '@gladoffice/platform/unzip-capped'
import { wallTime } from '@gladoffice/platform/wall-time'
import { renamedLocalKey } from './stored-keys'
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
export interface SettingsFile {
  [FORMAT_FIELD]: typeof FORMAT
  exported: string
  version: string
  categories: Partial<Record<Category, CategoryData>>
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
  recentFiles(): Promise<Pick<RecentFile, 'id' | 'size' | 'away'>[]>
  /** a recent file with its bytes; undefined once it is removed, or when its read must ask */
  readFile(id: string): Promise<OfficeFile | undefined>
  recovery(): Promise<OfficeFile[]>
  /** adds a document to the recent files; the id it got there */
  addFile(file: OfficeFile): Promise<string>
  /** stores a recovery copy under its id */
  putRecovery(file: OfficeFile): Promise<unknown>
  /** whether a document with this id is stored (a recent file or a recovery copy) */
  hasDocument(id: string): Promise<boolean>
  newId(): string
}

/** Everything this browser keeps that Export settings carries. */
export async function collectSettings(
  host: TransferHost,
  options: { version: string; now?: Date },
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
  return {
    [FORMAT_FIELD]: FORMAT,
    exported: (options.now ?? new Date()).toISOString(),
    version: options.version,
    categories,
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * A settings file read back, with only the keys each category may hold (a key never
 * exported, or one of another category, is dropped); undefined when it is not one.
 */
function parseSettings(value: unknown): SettingsFile | undefined {
  if (!isRecord(value) || value[FORMAT_FIELD] !== FORMAT || !isRecord(value.categories))
    return undefined
  const categories: SettingsFile['categories'] = {}
  for (const [name, data] of Object.entries(value.categories)) {
    if (!(CATEGORIES as readonly string[]).includes(name) || !isRecord(data)) return undefined
    const category = name as Category
    const clean: CategoryData = {}
    if (data.local !== undefined) {
      if (!isRecord(data.local)) return undefined
      for (const [name, text] of Object.entries(data.local)) {
        const key = renamedLocalKey(name) ?? name
        if (typeof text !== 'string' || localCategory(key) !== category) continue
        if (key !== name && typeof data.local[key] === 'string') continue
        const local = (clean.local ??= {})
        local[key] = text
      }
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
  // an older file's `recent` (the recent files' names) is ignored
  return {
    [FORMAT_FIELD]: FORMAT,
    exported: typeof value.exported === 'string' ? value.exported : '',
    version: typeof value.version === 'string' ? value.version : '',
    categories,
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
    // the file's first: a full storage refuses them, and then nothing is lost
    for (const [key, value] of Object.entries(data.local ?? {}))
      if (localCategory(key) === category) host.local.setItem(key, value)
    for (const key of current) if (data.local?.[key] === undefined) host.local.removeItem(key)
    for (const key of STORED_KEYS[category] ?? [])
      await host.settings.set(key, data.stored?.[key] ?? null)
    if (category === 'updates' && data.updateMode && host.updates)
      await host.updates.set(data.updateMode)
  }
}

/** about how many bytes of documents a backup carries: those this browser stores */
export async function documentsSize(host: TransferHost): Promise<number> {
  const [files, recovery] = await Promise.all([host.recentFiles(), host.recovery()])
  return (
    files.reduce((sum, file) => sum + (file.away ? 0 : file.size), 0) +
    recovery.reduce((sum, file) => sum + file.bytes.byteLength, 0)
  )
}

const FOLDERS = { files: 'documents/files/', recovery: 'documents/recovery/' } as const

/**
 * The backup zip: `settings.json` and each document as its bytes and its metadata. The recent
 * files are read and packed one at a time. `leftOut` counts those on disk only (`away`) that
 * were moved or deleted, or that the browser may not read without asking.
 */
export async function backupZip(
  settings: SettingsFile,
  host: TransferHost,
): Promise<{ bytes: Uint8Array; leftOut: number }> {
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let failed: Error | null = null
  const zip = new Zip((error, chunk) => {
    failed ??= error
    chunks.push(chunk as Uint8Array<ArrayBuffer>)
  })
  const add = (path: string, bytes: Uint8Array) => {
    const entry = new ZipDeflate(path)
    zip.add(entry)
    entry.push(bytes, true)
    if (failed) throw failed
  }
  const addDocument = (part: keyof typeof FOLDERS, index: number, file: OfficeFile) => {
    const { bytes, ...meta } = file
    add(`${FOLDERS[part]}${index}.json`, strToU8(JSON.stringify(meta)))
    add(`${FOLDERS[part]}${index}.bin`, bytes)
  }
  add('settings.json', strToU8(JSON.stringify(settings, null, 2)))
  let leftOut = 0
  for (const [index, { id, away }] of (await host.recentFiles()).entries()) {
    const file = await host.readFile(id)
    if (file) addDocument('files', index, file)
    else if (away) leftOut += 1
  }
  for (const [index, file] of (await host.recovery()).entries())
    addDocument('recovery', index, file)
  zip.end()
  return { bytes: new Uint8Array(await new Blob(chunks).arrayBuffer()), leftOut }
}

/** What a backup zip may declare before anything is expanded (as a package folder's zip). */
const BACKUP_LIMITS = { entry: 1024 ** 3, total: 2 * 1024 ** 3, count: 20_000 }

/** What an import file holds; undefined when it is not a GladOffice settings file. */
export function readBackup(
  bytes: Uint8Array,
): { settings: SettingsFile; documents: Documents } | undefined {
  try {
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
      const entries = unzipCapped(bytes, BACKUP_LIMITS)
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
            // what a recovery copy says of its file and its next Save (OfficeFile)
            ...(meta as Partial<OfficeFile>),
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
 * already stored is kept beside it, under a new id and a " (restored)" name. The recovery copy of
 * a restored file takes that file's id, by which opening the file finds it.
 */
export async function restoreDocuments(host: TransferHost, documents: Documents): Promise<number> {
  const beside = async (file: OfficeFile) =>
    (await host.hasDocument(file.id))
      ? { ...file, id: host.newId(), name: restoredName(file.name) }
      : file
  const restored = new Map<string, { id: string; renamed: boolean }>()
  for (const file of documents.files) {
    const own = await beside(file)
    restored.set(file.id, { id: await host.addFile(own), renamed: own !== file })
  }
  for (const file of documents.recovery) {
    const of = restored.get(file.id)
    // its own extension stays: the copy of a text file may be a Word document
    const name = of?.renamed ? restoredName(file.name) : file.name
    await host.putRecovery(of ? { ...file, id: of.id, name } : await beside(file))
  }
  return documents.files.length + documents.recovery.length
}

/** the file name of an export made on `date` */
export const exportName = (date: Date, zip: boolean): string =>
  `gladoffice-${zip ? 'backup' : 'settings'}-${wallTime(date).slice(0, 10)}.${zip ? 'zip' : 'json'}`
