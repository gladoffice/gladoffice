// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
/// <reference types="node" />
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { FONT_EMBED_STRINGS, FONT_PICKER_STRINGS } from '@gladoffice/fonts'
import { LANGS } from '@gladoffice/i18n'
import { describe, expect, it } from 'vitest'
import { en as publishEn } from '../publish/locales/en'
import { en as editorEn } from './en'

/** the editor's strings, and the Publish dialog's, which load with it */
const en: Record<string, string> = { ...editorEn, ...publishEn }

/**
 * The English dictionary defines the key set. Every literal passed to t() must be in it,
 * every key must still be used, and every language must translate every key with the
 * same {placeholders}.
 */
const SRC = fileURLToPath(new URL('..', import.meta.url))
/** Annotate for AI, a package of its own, is translated with the editor's t() */
const ANNOTATE = fileURLToPath(new URL('../../../annotate/src', import.meta.url))
const CATEGORIES = fileURLToPath(new URL('../../../templates/src/categories.ts', import.meta.url))
/** the style site reads some picker strings from this dictionary (its PICKER_KEYS) */
const STYLE_SITE_KEYS = fileURLToPath(
  new URL('../../../../apps/styles-site/src/lib/types.ts', import.meta.url),
)

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) {
      if (name !== 'i18n') sourceFiles(p, out)
    } else if (/\.(ts|svelte)$/.test(name) && !/\.test\./.test(name)) out.push(p)
  }
  return out
}

const sources = [...sourceFiles(SRC), ...sourceFiles(ANNOTATE)].map((file) => ({
  file,
  text: readFileSync(file, 'utf8'),
}))

function usedKeys(): Map<string, string> {
  const keys = new Map<string, string>()
  // the shared font picker (@gladoffice/fonts) is translated with the editor's t()
  for (const key of FONT_PICKER_STRINGS) keys.set(key, '@gladoffice/fonts FontPicker')
  for (const key of FONT_EMBED_STRINGS) keys.set(key, '@gladoffice/fonts FontEmbedList')
  const call = /\bt\(\s*'((?:\\.|[^'])*)'\s*[,)]/g
  for (const { file, text } of sources) {
    for (const m of text.matchAll(call)) {
      const key = m[1].replace(/\\'/g, "'")
      if (/[A-Za-z]/.test(key) && !keys.has(key)) keys.set(key, file.slice(SRC.length))
    }
  }
  return keys
}

/** the SmartArt layouts' names and the shared diagram parts' labels, which the editor translates */
const DIAGRAM_LABELS = [
  'diagram-core/src/model.ts',
  'ui/src/svelte/DiagramNodePanel.svelte',
  'ui/src/svelte/DiagramMermaid.svelte',
].map((file) => fileURLToPath(new URL(`../../../${file}`, import.meta.url)))

/** every quoted string in the source: data-driven keys (labels in tables) live there */
function literals(): Set<string> {
  const out = new Set<string>()
  const texts = [
    ...sources.map((s) => s.text),
    readFileSync(CATEGORIES, 'utf8'),
    readFileSync(STYLE_SITE_KEYS, 'utf8'),
    ...DIAGRAM_LABELS.map((file) => readFileSync(file, 'utf8')),
  ]
  for (const text of texts)
    for (const m of text.matchAll(/'((?:\\.|[^'\n])*)'|"((?:\\.|[^"\n])*)"/g))
      out.add((m[1] ?? m[2]).replace(/\\'/g, "'"))
  return out
}

const placeholders = (s: string) =>
  [...s.matchAll(/\{(\w+)(?:\}|, plural,)/g)].map((m) => m[1]).sort()

const dicts = import.meta.glob<{ default: Record<string, string> }>('./locales/*.ts', {
  eager: true,
})
const publishDicts = import.meta.glob<{ default: Record<string, string> }>(
  '../publish/locales/*.ts',
  { eager: true },
)
const dictOf = (lang: string) => {
  const own = dicts[`./locales/${lang}.ts`]?.default
  const publish = publishDicts[`../publish/locales/${lang}.ts`]?.default
  return own && publish ? { ...own, ...publish } : undefined
}

describe('i18n coverage', () => {
  const keys = usedKeys()
  const enKeys = Object.keys(en)

  it('finds the UI strings', () => {
    expect(keys.size).toBeGreaterThan(200)
  })

  it('every t() string is an English key', () => {
    const missing = [...keys].filter(([k]) => !(k in en)).map(([k, f]) => `${k}  (${f})`)
    expect(missing).toEqual([])
  })

  it('a string is in one of the two sets', () => {
    expect(Object.keys(publishEn).filter((k) => k in editorEn)).toEqual([])
  })

  it('every English key is still used', () => {
    const all = literals()
    expect(enKeys.filter((k) => !keys.has(k) && !all.has(k))).toEqual([])
  })

  it('no label is glued together from two translations', () => {
    // `${t('Vertical align')}: ${t('top')}` cannot be reordered or punctuated by a
    // translator: such a label is one key, or one key with {placeholders}
    const glued = /\$\{t\([^`\n]*\$\{t\(|\{t\([^}\n]*\)\}[^"\n<>{}]{0,4}\{t\(/
    const found = sources.flatMap(({ file, text }) =>
      text
        .split('\n')
        .filter((line) => glued.test(line))
        .map((line) => `${file.slice(SRC.length)}: ${line.trim()}`),
    )
    expect(found).toEqual([])
  })

  it('no title, label or placeholder in markup is hard-coded English', () => {
    const literal = /\b(?:title|aria-label|aria-valuetext|placeholder|alt)="[A-Z][a-z][^"{]*"/
    const found = sources
      .filter(({ file }) => file.endsWith('.svelte'))
      .flatMap(({ file, text }) =>
        text
          .split('\n')
          .filter((line) => literal.test(line))
          .map((line) => `${file.slice(SRC.length)}: ${line.trim()}`),
      )
    expect(found).toEqual([])
  })

  it('the English dictionary maps every key to itself', () => {
    expect(Object.entries(en).filter(([k, v]) => k !== v)).toEqual([])
  })

  for (const lang of LANGS.filter((l) => l !== 'en')) {
    it(`every dictionary has every English key with the same placeholders (${lang})`, () => {
      const dict = dictOf(lang)
      expect(dict, `locales/${lang}.ts`).toBeDefined()
      expect(Object.keys(dict!).sort()).toEqual([...enKeys].sort())
      const bad = enKeys.filter(
        (k) => !dict![k]?.trim() || placeholders(dict![k]).join() !== placeholders(k).join(),
      )
      expect(bad).toEqual([])
    })
  }
})
