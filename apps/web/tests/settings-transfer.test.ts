// SPDX-License-Identifier: Apache-2.0
// Export settings and Import settings (docs/spec/shell.md, Settings › Back up).
import { globSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { strToU8 } from 'fflate'
import type { OfficeFile } from '@gladoffice/platform'
import { classified, EXCLUDED_KEYS, LOCAL_KEYS } from '../src/settings/transfer-keys'
import {
  LEGACY_LOCAL_KEYS,
  migrateStoredAiConfiguration,
  migrateStoredKeys,
  renamedLocalKey,
} from '../src/settings/stored-keys'
import {
  applySettings,
  backupZip,
  collectSettings,
  documentsSize,
  exportName,
  readBackup,
  restoreDocuments,
  restoredName,
  type TransferHost,
} from '../src/settings/transfer'

const repo = resolve('../..')

/** A browser's storage as a Map, in the order keys were written. */
class MemoryStorage implements Storage {
  map = new Map<string, string>()
  get length() {
    return this.map.size
  }
  key(index: number) {
    return [...this.map.keys()][index] ?? null
  }
  getItem(key: string) {
    return this.map.get(key) ?? null
  }
  setItem(key: string, value: string) {
    this.map.set(key, value)
  }
  removeItem(key: string) {
    this.map.delete(key)
  }
  clear() {
    this.map.clear()
  }
}

const doc = (id: string, name: string, text: string): OfficeFile => ({
  id,
  name,
  mimeType: 'text/plain',
  lastModified: 1_700_000_000_000,
  bytes: strToU8(text),
})

function host(options: { desktop?: boolean; ownIds?: boolean } = {}) {
  const local = new MemoryStorage()
  const stored = new Map<string, unknown>()
  const files: OfficeFile[] = []
  const recovery: OfficeFile[] = []
  let mode = 'auto'
  let next = 0
  const value: TransferHost = {
    local,
    settings: {
      get: async <T>(key: string, fallback: T) =>
        stored.has(key) ? (stored.get(key) as T) : fallback,
      set: async <T>(key: string, setting: T) => void stored.set(key, setting),
    },
    updates: options.desktop
      ? { get: async () => mode, set: async (chosen: string) => (mode = chosen) }
      : undefined,
    recentFiles: async () => files.map(({ id, bytes }) => ({ id, size: bytes.byteLength })),
    readFile: async (id) => files.find((file) => file.id === id),
    recovery: async () => [...recovery],
    addFile: async (file) => {
      const id = options.ownIds ? `own-${++next}` : file.id
      files.push({ ...file, id })
      return id
    },
    putRecovery: async (file) => void recovery.push(file),
    hasDocument: async (id) => [...files, ...recovery].some((file) => file.id === id),
    newId: () => `new-${++next}`,
  }
  return { host: value, local, stored, files, recovery, mode: () => mode }
}

/**
 * key constants the scan finds that name no storage: the placeholder an editor frame's AI
 * configuration carries instead of the API key (ai-web settings.ts, KEY_HELD_BY_SHELL)
 */
const NOT_STORAGE = new Set(['gladoffice-key-held-by-the-shell'])

const MIGRATION_SOURCE = 'apps/web/src/settings/stored-keys.ts'
// globSync gives `\` on Windows; the names and patterns here use `/`
const sourceFiles = (pattern: string) =>
  globSync(pattern, { cwd: repo })
    .map((file) => file.replaceAll('\\', '/'))
    .filter(
      (file) =>
        file !== MIGRATION_SOURCE &&
        !/\.test\.|\/tests?\/|\/vendor\/|node_modules|\.d\.ts$/.test(file),
    )

/** every key a storage call or a key constant names in the app's sources */
function storedKeys(): string[] {
  const sources = sourceFiles('{apps,packages}/*/src/**/*.{ts,tsx,svelte,js,mjs}')
  const literal = `(['"\`])([A-Za-z][^'"\`$\\s]*[.:-][^'"\`$\\s]*)\\1`
  const keys = new Set<string>()
  for (const file of sources) {
    const text = readFileSync(resolve(repo, file), 'utf8')
    if (!/localStorage|sessionStorage|settings\.(?:get|set)\b|[lL]ocalPref/.test(text)) continue
    for (const match of text.matchAll(
      new RegExp(
        `(?:getItem|setItem|removeItem|settings\\.(?:get|set)(?:<[^>]*>)?)\\(\\s*${literal}`,
        'g',
      ),
    ))
      keys.add(match[2]!)
    for (const match of text.matchAll(
      new RegExp(`\\b\\w*(?:KEY|Key|key)\\w*\\s*(?::\\s*[\\w<>\\[\\]| ]+)?=\\s*${literal}`, 'g'),
    ))
      keys.add(match[2]!)
    // a localStorage name wherever it is written: a constant of any name, a shared helper's argument
    for (const match of text.matchAll(/(['"`])(gladoffice\.[a-z]+\.[a-z][A-Za-z]*)\1/g))
      keys.add(match[2]!)
  }
  return [...keys].filter((key) => !NOT_STORAGE.has(key)).sort()
}

describe('settings transfer', () => {
  it('startup migration moves stored values and removes old keys', () => {
    const { local } = host()
    const formerCertificateKey = ['one', 'true', 'pdf'].join('') + '-trusted-certificates-v1'
    local.setItem('gladoffice-docs.navWidth', '240')
    local.setItem('artboard:panel-width:design', '320')
    local.setItem('gladoffice-music-accompaniment:id:one', 'off')
    local.setItem('gladoffice-svg-editor', 'image')
    local.setItem('artboard:snapping', '0')
    local.setItem(formerCertificateKey, '[]')
    local.setItem('gladoffice-pdf-trusted-certificates-v1', '[{"fingerprint":"ab"}]')
    local.setItem('otp.author', 'PDF author')
    local.setItem('gladoffice-comment-author', 'Comments author')
    local.setItem('other.storageKey', 'untouched')

    migrateStoredKeys(local)

    expect(Object.fromEntries(local.map)).toEqual({
      'gladoffice.docs.navWidth': '240',
      'gladoffice.artboard.panelWidth:design': '320',
      'gladoffice.music.accompaniment:id:one': 'off',
      'gladoffice.shell.openWith:svg': 'image',
      'gladoffice.artboard.snapping': '0',
      'gladoffice.pdf.trustedCertificates': '[{"fingerprint":"ab"}]',
      'gladoffice.ui.userName': 'Comments author',
      'other.storageKey': 'untouched',
    })
  })

  it('remembered AI configuration moves within IndexedDB without entering localStorage', async () => {
    const { host: app, stored, local } = host()
    const previous = 'gladoffice.ai.configuration.v1'
    const current = 'gladoffice.ai.configuration'
    const secret = { apiKey: 'provider-secret' }
    stored.set(previous, secret)
    await migrateStoredAiConfiguration(app.settings)
    expect(stored.get(current)).toEqual(secret)
    expect(stored.get(previous)).toBeNull()
    expect(local.length).toBe(0)
    stored.set(previous, secret)
    stored.set(current, null)
    await migrateStoredAiConfiguration(app.settings)
    expect(stored.get(current)).toBeNull()
  })

  it('startup migration keeps existing new values and is idempotent', () => {
    const { local } = host()
    local.setItem('otp.author', 'PDF author')
    local.setItem('gladoffice-comment-author', 'Comments author')
    local.setItem('gladoffice-name', 'Shared name')
    local.setItem('gladoffice.ui.userName', '')
    local.setItem('artboard:panel-width:design', '400')
    local.setItem('gladoffice.artboard.panelWidth:design', '300')

    migrateStoredKeys(local)
    const expected = {
      'gladoffice.ui.userName': '',
      'gladoffice.artboard.panelWidth:design': '300',
    }
    expect(Object.fromEntries(local.map)).toEqual(expected)
    migrateStoredKeys(local)
    expect(Object.fromEntries(local.map)).toEqual(expected)
  })

  it('startup migration preserves values when storage refuses writes', () => {
    const { local } = host()
    local.setItem('gladoffice-docs.navWidth', '240')
    const set = vi.spyOn(local, 'setItem').mockImplementation(() => {
      throw new DOMException('Storage is full', 'QuotaExceededError')
    })
    expect(() => migrateStoredKeys(local)).not.toThrow()
    expect(local.getItem('gladoffice-docs.navWidth')).toBe('240')
    set.mockRestore()
    vi.spyOn(local, 'length', 'get').mockImplementation(() => {
      throw new DOMException('Storage is blocked', 'SecurityError')
    })
    expect(() => migrateStoredKeys(local)).not.toThrow()
  })

  it('settings import accepts legacy names and prefers new names when both are present', async () => {
    const to = host()
    const { settings } = readBackup(
      strToU8(
        JSON.stringify({
          'gladoffice-settings': 1,
          categories: {
            appearance: {
              local: {
                'gladoffice.ui.theme': 'light',
                'gladoffice-theme': 'dark',
                'gladoffice-lang': 'de',
              },
            },
            editors: { local: { 'artboard:rail-width:slides': '240', 'otp.signatures': '[]' } },
            offline: { local: { 'gladoffice-pdf-editor': 'pdf' } },
          },
        }),
      ),
    )!
    await applySettings(to.host, settings, ['appearance', 'editors', 'offline'])
    expect(Object.fromEntries(to.local.map)).toEqual({
      'gladoffice.ui.theme': 'light',
      'gladoffice.ui.language': 'de',
      'gladoffice.artboard.railWidth:slides': '240',
      'gladoffice.shell.openWith:pdf': 'pdf',
    })
  })

  it('every stored settings key is exported or excluded', () => {
    const keys = storedKeys()
    // the scan finds the app's keys at all
    expect(keys).toContain('gladoffice.ui.language')
    expect(keys).toContain('gladoffice.ai.configuration')
    expect(keys).toContain('gladoffice.image.looks')
    const unclassified = keys.filter((key) => !classified(key))
    expect(unclassified, 'add each to transfer-keys.ts, exported or excluded').toEqual([])
    // and no key is both
    for (const keysOfCategory of Object.values(LOCAL_KEYS))
      for (const key of keysOfCategory)
        if (typeof key === 'string') expect(EXCLUDED_KEYS).not.toContain(key)
  })

  it('runtime sources use only the new stored key names', () => {
    const sources = sourceFiles(
      '{{apps,packages}/*/src,apps/web/config,apps/web/site}/**/*.{ts,tsx,js,mjs,svelte,astro}',
    ).concat('apps/web/index.html')
    const legacyTemplates = new Set([
      'gladoffice-${choice.id}-editor',
      'gladoffice-home-${name}',
      'artboard:${pane.name}:${kind}',
    ])
    const stale: string[] = []
    for (const file of sources) {
      const source = readFileSync(resolve(repo, file), 'utf8')
      for (const [, , key] of source.matchAll(/(['"`])([a-z][\w.:${}-]*)\1/gi))
        if (renamedLocalKey(key!) || legacyTemplates.has(key!)) stale.push(`${file}: ${key}`)
    }
    expect(stale).toEqual([])
    for (const name of LEGACY_LOCAL_KEYS.values())
      expect(name).toMatch(/^gladoffice\.[a-z]+\.[a-z][a-zA-Z]*$/)
  })

  it('settings export and import round trip by category', async () => {
    const from = host({ desktop: true })
    from.local.setItem('gladoffice.ui.theme', 'dark')
    from.local.setItem('gladoffice.ui.language', 'de')
    from.local.setItem('gladoffice.ui.userName', 'Ada')
    from.local.setItem('gladoffice.ui.motion', 'reduced')
    from.local.setItem('gladoffice.home.layout', '{"version":1}')
    from.local.setItem('gladoffice.docs.measurementUnit', 'cm')
    from.local.setItem('gladoffice.artboard.railWidth:slides', '240')
    from.local.setItem('gladoffice.music.accompaniment:doc-1', 'off')
    from.local.setItem('gladoffice.shell.openWith:pdf', 'pdf')
    from.local.setItem('gladoffice.shell.offlineMode', 'full')
    from.local.setItem('gladoffice.ui.ocrLanguage', 'fra')
    from.stored.set('gladoffice.ai.instructions.v1', 'Be brief.')
    from.stored.set('shell.recentSort', 'name')
    from.files.push(doc('a', 'a.txt', 'A'))
    const file = await collectSettings(from.host, {
      version: '1.0.0-alpha.1',
      now: new Date('2026-11-20T10:00:00Z'),
    })
    expect(file['gladoffice-settings']).toBe(1)
    expect(Object.keys(file.categories).sort()).toEqual(
      ['ai', 'appearance', 'editors', 'home', 'ocr', 'offline', 'settings', 'updates'].sort(),
    )
    expect(file.categories.editors?.local).toEqual({
      'gladoffice.docs.measurementUnit': 'cm',
      'gladoffice.artboard.railWidth:slides': '240',
      'gladoffice.music.accompaniment:doc-1': 'off',
    })
    expect(file.categories.updates?.updateMode).toBe('auto')
    // the recent files are no part of the settings file
    expect(JSON.stringify(file)).not.toContain('a.txt')
    expect(exportName(new Date('2026-11-20T10:00:00Z'), false)).toBe(
      'gladoffice-settings-2026-11-20.json',
    )

    // a JSON file read back: the chosen categories replace the current ones
    const to = host({ desktop: true })
    to.local.setItem('gladoffice.ui.theme', 'light')
    to.local.setItem('gladoffice.docs.spellcheck', 'off')
    to.local.setItem('gladoffice.ui.language', 'fr')
    // an older file's recent-files names are ignored
    const read = readBackup(
      strToU8(JSON.stringify({ ...file, recent: [{ name: 'a.txt', mimeType: 'text/plain' }] })),
    )!
    expect(read.settings).not.toHaveProperty('recent')
    expect(read.documents).toEqual({ files: [], recovery: [] })
    await applySettings(to.host, read.settings, ['appearance', 'editors', 'ai', 'updates'])
    expect(to.local.getItem('gladoffice.ui.theme')).toBe('dark')
    expect(to.local.getItem('gladoffice.ui.language')).toBe('de')
    // an editor key the file does not have goes: the category is replaced
    expect(to.local.getItem('gladoffice.docs.spellcheck')).toBeNull()
    expect(to.local.getItem('gladoffice.docs.measurementUnit')).toBe('cm')
    expect(to.stored.get('gladoffice.ai.instructions.v1')).toBe('Be brief.')
    // categories left unchecked stay as they were
    expect(to.local.getItem('gladoffice.ui.userName')).toBeNull()
    expect(to.local.getItem('gladoffice.shell.offlineMode')).toBeNull()
    await applySettings(to.host, read.settings, ['settings', 'offline'])
    expect(to.local.getItem('gladoffice.ui.userName')).toBe('Ada')
    expect(to.local.getItem('gladoffice.ui.motion')).toBe('reduced')
    expect(to.local.getItem('gladoffice.shell.openWith:pdf')).toBe('pdf')
  })

  it('an import the storage has no room for loses none of the present settings', async () => {
    const from = host()
    from.local.setItem('gladoffice.image.looks', 'too long')
    const { settings } = readBackup(
      strToU8(JSON.stringify(await collectSettings(from.host, { version: '1' }))),
    )!
    const to = host()
    to.local.setItem('gladoffice.image.looks', 'mine')
    to.local.setItem('gladoffice.image.brushes', 'mine too')
    to.local.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError')
    }
    await expect(applySettings(to.host, settings, ['editors'])).rejects.toThrow('full')
    expect(to.local.getItem('gladoffice.image.looks')).toBe('mine')
    expect(to.local.getItem('gladoffice.image.brushes')).toBe('mine too')
  })

  it('keys never exported are neither written nor read back', async () => {
    const from = host()
    from.stored.set('gladoffice.ai.configuration', { apiKey: 'secret' })
    from.local.setItem('gladoffice.ai.connectHosts', '["evil"]')
    from.local.setItem('gladoffice.pdf.signatures', '[]')
    from.local.setItem('gladoffice.ui.theme', 'dark')
    const file = await collectSettings(from.host, { version: '1' })
    const text = JSON.stringify(file)
    expect(text).not.toContain('secret')
    expect(text).not.toContain('configuration')
    expect(text).not.toContain('connect-hosts')

    // a hand-edited file that adds them, or puts a key under another category
    const edited = structuredClone(file) as unknown as {
      categories: Record<
        string,
        { local?: Record<string, string>; stored?: Record<string, unknown> }
      >
    }
    edited.categories.appearance!.local!['gladoffice.ai.connectHosts'] = '["evil"]'
    edited.categories.appearance!.local!['gladoffice.ui.userName'] = 'Mallory'
    edited.categories.ai = { stored: { 'gladoffice.ai.configuration': { apiKey: 'stolen' } } }
    const to = host()
    const read = readBackup(strToU8(JSON.stringify(edited)))!
    await applySettings(to.host, read.settings, ['appearance', 'ai'])
    expect(to.local.getItem('gladoffice.ui.theme')).toBe('dark')
    expect(to.local.getItem('gladoffice.ai.connectHosts')).toBeNull()
    expect(to.local.getItem('gladoffice.ui.userName')).toBeNull()
    expect(to.stored.has('gladoffice.ai.configuration')).toBe(false)
  })

  it('invalid files are refused with nothing changed', async () => {
    const { zipSync } = await import('fflate')
    for (const bytes of [
      strToU8('not json'),
      strToU8('{"gladoffice-settings": 2, "categories": {}}'),
      strToU8('{"categories": {}}'),
      strToU8('{"gladoffice-settings": 1, "categories": {"unknown": {}}}'),
      strToU8('{"gladoffice-settings": 1, "categories": {"appearance": {"local": []}}}'),
      // a zip without settings.json, and a broken zip
      zipSync({ 'other.json': strToU8('{}') }),
      new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]),
    ])
      expect(readBackup(bytes)).toBeUndefined()
  })

  it('a backup zip is read within the zip limits', async () => {
    const { zipSync } = await import('fflate')
    const settings = strToU8(JSON.stringify({ 'gladoffice-settings': 1, categories: {} }))
    const entries: Record<string, Uint8Array> = { 'settings.json': settings }
    // more entries than any backup holds: refused before anything is expanded
    for (let index = 0; index <= 20_000; index++) entries[`x/${index}`] = new Uint8Array(0)
    expect(readBackup(zipSync(entries, { level: 0 }))).toBeUndefined()
    expect(readBackup(zipSync({ 'settings.json': settings }))).toBeDefined()
  })

  it('a backup zip carries settings and documents and restores them beside existing ones', async () => {
    const from = host()
    from.local.setItem('gladoffice.ui.theme', 'dark')
    from.files.push(doc('report', 'report.docx', 'one'), doc('notes', 'notes', 'two'))
    // what a copy says of its file, and of the questions its next Save asks
    const said = { base: 'digest', saveAsFirst: 'opened' as const }
    from.recovery.push({ ...doc('draft', 'draft.txt', 'unsaved'), ...said })
    expect(await documentsSize(from.host)).toBe(3 + 3 + 7)
    const settings = await collectSettings(from.host, { version: '1' })
    const { bytes: zip, leftOut } = await backupZip(settings, from.host)
    expect(leftOut).toBe(0)
    expect(exportName(new Date('2026-11-20T10:00:00Z'), true)).toBe(
      'gladoffice-backup-2026-11-20.zip',
    )

    const to = host()
    // a document with the same id is already here: both are kept
    to.files.push(doc('report', 'report.docx', 'mine'))
    const read = readBackup(zip)!
    expect(read.settings.categories.appearance?.local).toEqual({ 'gladoffice.ui.theme': 'dark' })
    expect(read.documents.files.map((file) => file.name).sort()).toEqual(['notes', 'report.docx'])
    expect(await restoreDocuments(to.host, read.documents)).toBe(3)
    expect(to.files.map((file) => [file.id, file.name])).toEqual([
      ['report', 'report.docx'],
      ...read.documents.files.map((file) =>
        file.id === 'report' ? ['new-1', 'report (restored).docx'] : [file.id, file.name],
      ),
    ])
    expect(new TextDecoder().decode(to.files.at(0)!.bytes)).toBe('mine')
    expect(to.recovery.map((file) => [file.id, new TextDecoder().decode(file.bytes)])).toEqual([
      ['draft', 'unsaved'],
    ])
    expect(to.recovery[0]).toMatchObject(said)
    expect(restoredName('notes')).toBe('notes (restored)')
  })

  it('a restored recovery copy belongs to its restored file, whatever id that one got', async () => {
    const report = doc('report', 'report.docx', 'saved')
    const edited = { ...report, bytes: strToU8('edited') }
    const documents = { files: [report], recovery: [edited, doc('draft', 'draft.txt', 'new')] }
    // the platform gives each file an id of its own
    const to = host({ ownIds: true })
    await restoreDocuments(to.host, documents)
    expect(to.files.map((file) => file.id)).toEqual(['own-1'])
    expect(to.recovery.map((file) => [file.id, file.name])).toEqual([
      ['own-1', 'report.docx'],
      ['draft', 'draft.txt'],
    ])
    // beside a file of the same id, both under the new name
    const beside = host({ ownIds: true })
    beside.files.push(doc('report', 'report.docx', 'mine'))
    await restoreDocuments(beside.host, documents)
    const [, file] = beside.files
    expect(file!.name).toBe('report (restored).docx')
    expect(beside.recovery[0]).toMatchObject({ id: file!.id, name: file!.name })
    // a text file whose next save is Word: the copy's bytes are Word's
    const word = { ...edited, name: 'report.docx' }
    const text = { files: [{ ...report, name: 'report.md' }], recovery: [word] }
    const third = host({ ownIds: true })
    await restoreDocuments(third.host, text)
    expect(third.recovery[0]).toMatchObject({ id: 'own-1', name: 'report.docx' })
    third.files.push(doc('report', 'report.md', 'mine'))
    await restoreDocuments(third.host, text)
    expect(third.recovery[1]!.name).toBe('report (restored).docx')
  })

  it('a backup reads the recent files one at a time and skips one removed meanwhile', async () => {
    const from = host()
    from.files.push(doc('a', 'a.txt', 'A'), doc('gone', 'gone.txt', 'G'), doc('c', 'c.txt', 'C'))
    const { readFile } = from.host
    let reading = 0
    from.host.readFile = async (id) => {
      expect(++reading).toBe(1)
      await new Promise((resolve) => setTimeout(resolve, 1))
      reading -= 1
      return id === 'gone' ? undefined : readFile(id)
    }
    const settings = await collectSettings(from.host, { version: '1' })
    const { bytes: zip, leftOut } = await backupZip(settings, from.host)
    const { files } = readBackup(zip)!.documents
    expect(files.map(({ name, bytes }) => [name, new TextDecoder().decode(bytes)])).toEqual([
      ['a.txt', 'A'],
      ['c.txt', 'C'],
    ])
    expect(leftOut).toBe(0)
  })

  it('a backup counts the files it leaves out, whose copy went and whose read has to ask', async () => {
    const from = host()
    from.files.push(doc('kept', 'kept.txt', 'K'), doc('away', 'away.txt', 'on disk only'))
    from.files.push(doc('open', 'open.txt', 'read from disk'))
    const { recentFiles, readFile } = from.host
    from.host.recentFiles = async () =>
      (await recentFiles()).map((file) =>
        file.id === 'kept' ? file : { ...file, away: true as const },
      )
    from.host.readFile = async (id) => (id === 'away' ? undefined : readFile(id))
    // the browser keeps none of the others' bytes
    expect(await documentsSize(from.host)).toBe(1)
    const settings = await collectSettings(from.host, { version: '1' })
    const { bytes: zip, leftOut } = await backupZip(settings, from.host)
    expect(readBackup(zip)!.documents.files.map(({ name }) => name)).toEqual([
      'kept.txt',
      'open.txt',
    ])
    expect(leftOut).toBe(1)
  })
})
