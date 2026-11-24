// SPDX-License-Identifier: Apache-2.0
// Export settings and Import settings (docs/spec/shell.md, Settings › Back up).
import { globSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { strToU8 } from 'fflate'
import type { OfficeFile } from '@gladoffice/platform'
import { classified, EXCLUDED_KEYS, LOCAL_KEYS } from '../src/settings/transfer-keys'
import {
  applySettings,
  backupZip,
  collectDocuments,
  collectSettings,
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

function host(options: { desktop?: boolean } = {}) {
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
    recentFiles: async () => [...files],
    recovery: async () => [...recovery],
    addFile: async (file) => void files.push(file),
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

/** every key a storage call or a key constant names in the app's sources */
function storedKeys(): string[] {
  const sources = globSync('{apps,packages}/*/src/**/*.{ts,tsx,svelte,js,mjs}', {
    cwd: repo,
  }).filter((file) => !/\.test\.|\/tests?\/|\/vendor\/|node_modules|\.d\.ts$/.test(file))
  const literal = `(['"\`])([A-Za-z][^'"\`$\\s]*[.:-][^'"\`$\\s]*)\\1`
  const keys = new Set<string>()
  for (const file of sources) {
    const text = readFileSync(resolve(repo, file), 'utf8')
    if (!/localStorage|sessionStorage|settings\.(?:get|set)\b/.test(text)) continue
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
  }
  return [...keys].filter((key) => !NOT_STORAGE.has(key)).sort()
}

describe('settings transfer', () => {
  it('every stored settings key is exported or excluded', () => {
    const keys = storedKeys()
    // the scan finds the app's keys at all
    expect(keys).toContain('gladoffice-theme')
    expect(keys).toContain('gladoffice.ai.configuration.v1')
    const unclassified = keys.filter((key) => !classified(key))
    expect(unclassified, 'add each to transfer-keys.ts, exported or excluded').toEqual([])
    // and no key is both
    for (const keysOfCategory of Object.values(LOCAL_KEYS))
      for (const key of keysOfCategory)
        if (typeof key === 'string') expect(EXCLUDED_KEYS).not.toContain(key)
  })

  it('settings export and import round trip by category', async () => {
    const from = host({ desktop: true })
    from.local.setItem('gladoffice-theme', 'dark')
    from.local.setItem('gladoffice-lang', 'de')
    from.local.setItem('gladoffice-name', 'Ada')
    from.local.setItem('gladoffice-motion', 'reduced')
    from.local.setItem('gladoffice-home-layout', '{"version":1}')
    from.local.setItem('gladoffice-docs.measurementUnit', 'cm')
    from.local.setItem('artboard:rail-width:slides', '240')
    from.local.setItem('gladoffice-music-accompaniment:doc-1', 'off')
    from.local.setItem('gladoffice-pdf-editor', 'pdf')
    from.local.setItem('gladoffice-offline-mode', 'full')
    from.local.setItem('gladoffice-ocr-language', 'fra')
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
      'gladoffice-docs.measurementUnit': 'cm',
      'artboard:rail-width:slides': '240',
      'gladoffice-music-accompaniment:doc-1': 'off',
    })
    expect(file.categories.updates?.updateMode).toBe('auto')
    // the recent files are no part of the settings file
    expect(JSON.stringify(file)).not.toContain('a.txt')
    expect(exportName(new Date('2026-11-20T10:00:00Z'), false)).toBe(
      'gladoffice-settings-2026-11-20.json',
    )

    // a JSON file read back: the chosen categories replace the current ones
    const to = host({ desktop: true })
    to.local.setItem('gladoffice-theme', 'light')
    to.local.setItem('gladoffice-docs.spellcheck', 'off')
    to.local.setItem('gladoffice-lang', 'fr')
    // an older file's recent-files names are ignored
    const read = readBackup(
      strToU8(JSON.stringify({ ...file, recent: [{ name: 'a.txt', mimeType: 'text/plain' }] })),
    )!
    expect(read.settings).not.toHaveProperty('recent')
    expect(read.documents).toEqual({ files: [], recovery: [] })
    await applySettings(to.host, read.settings, ['appearance', 'editors', 'ai', 'updates'])
    expect(to.local.getItem('gladoffice-theme')).toBe('dark')
    expect(to.local.getItem('gladoffice-lang')).toBe('de')
    // an editor key the file does not have goes: the category is replaced
    expect(to.local.getItem('gladoffice-docs.spellcheck')).toBeNull()
    expect(to.local.getItem('gladoffice-docs.measurementUnit')).toBe('cm')
    expect(to.stored.get('gladoffice.ai.instructions.v1')).toBe('Be brief.')
    // categories left unchecked stay as they were
    expect(to.local.getItem('gladoffice-name')).toBeNull()
    expect(to.local.getItem('gladoffice-offline-mode')).toBeNull()
    await applySettings(to.host, read.settings, ['settings', 'offline'])
    expect(to.local.getItem('gladoffice-name')).toBe('Ada')
    expect(to.local.getItem('gladoffice-motion')).toBe('reduced')
    expect(to.local.getItem('gladoffice-pdf-editor')).toBe('pdf')
  })

  it('keys never exported are neither written nor read back', async () => {
    const from = host()
    from.stored.set('gladoffice.ai.configuration.v1', { apiKey: 'secret' })
    from.local.setItem('gladoffice-connect-hosts', '["evil"]')
    from.local.setItem('otp.signatures', '[]')
    from.local.setItem('gladoffice-theme', 'dark')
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
    edited.categories.appearance!.local!['gladoffice-connect-hosts'] = '["evil"]'
    edited.categories.appearance!.local!['gladoffice-name'] = 'Mallory'
    edited.categories.ai = { stored: { 'gladoffice.ai.configuration.v1': { apiKey: 'stolen' } } }
    const to = host()
    const read = readBackup(strToU8(JSON.stringify(edited)))!
    await applySettings(to.host, read.settings, ['appearance', 'ai'])
    expect(to.local.getItem('gladoffice-theme')).toBe('dark')
    expect(to.local.getItem('gladoffice-connect-hosts')).toBeNull()
    expect(to.local.getItem('gladoffice-name')).toBeNull()
    expect(to.stored.has('gladoffice.ai.configuration.v1')).toBe(false)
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

  it('a backup zip carries settings and documents and restores them beside existing ones', async () => {
    const from = host()
    from.local.setItem('gladoffice-theme', 'dark')
    from.files.push(doc('report', 'report.docx', 'one'), doc('notes', 'notes', 'two'))
    from.recovery.push(doc('draft', 'draft.txt', 'unsaved'))
    const documents = await collectDocuments(from.host)
    expect(documents.bytes).toBe(3 + 3 + 7)
    const settings = await collectSettings(from.host, { version: '1' })
    const zip = backupZip(settings, documents)
    expect(exportName(new Date('2026-11-20T10:00:00Z'), true)).toBe(
      'gladoffice-backup-2026-11-20.zip',
    )

    const to = host()
    // a document with the same id is already here: both are kept
    to.files.push(doc('report', 'report.docx', 'mine'))
    const read = readBackup(zip)!
    expect(read.settings.categories.appearance?.local).toEqual({ 'gladoffice-theme': 'dark' })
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
    expect(restoredName('notes')).toBe('notes (restored)')
  })
})
