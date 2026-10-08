/// <reference types="node" />
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import './dicts'
import { hasTranslation, LOCALES } from './index'

/**
 * Every literal passed to t()/tr() in the editor must be translated into every
 * shipped locale, so no half-English UI can slip in with a new feature.
 */
const SRC = fileURLToPath(new URL('..', import.meta.url))

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) {
      if (name !== 'i18n') sourceFiles(p, out)
    } else if (/\.(tsx?|svelte)$/.test(name) && !/\.test\./.test(name)) out.push(p)
  }
  return out
}

function usedKeys(): Map<string, string> {
  const keys = new Map<string, string>()
  const call = /\b(?:t|tr)\(\s*'((?:\\.|[^'])*)'\s*\)/g
  for (const file of sourceFiles(SRC)) {
    const src = readFileSync(file, 'utf8')
    for (const m of src.matchAll(call)) {
      const key = m[1].replace(/\\'/g, "'")
      if (/[A-Za-z]/.test(key) && !keys.has(key)) keys.set(key, file.slice(SRC.length))
    }
  }
  return keys
}

describe('i18n coverage', () => {
  const keys = usedKeys()

  it('finds the UI strings', () => {
    expect(keys.size).toBeGreaterThan(200)
  })

  for (const { id } of LOCALES.filter((l) => l.id !== 'en')) {
    it(`every t()/tr() string has a ${id} translation`, () => {
      const missing = [...keys]
        .filter(([k]) => !hasTranslation(id, k))
        .map(([k, f]) => `${k}  (${f})`)
      expect(missing).toEqual([])
    })
  }
})
