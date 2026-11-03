// SPDX-License-Identifier: Apache-2.0
// The document model, usable without Svelte (PPTX import/export, the CLI).
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import * as model from './model'

describe('model entry', () => {
  it('model entry loads without svelte', () => {
    expect(typeof model.parseGladOfficeFile).toBe('function')
    expect(typeof model.serializeDoc).toBe('function')
    expect(typeof model.docFromTemplate).toBe('function')
    expect(typeof model.textParagraphs).toBe('function')
    // nothing it reaches imports a .svelte file or a rune module
    const seen = new Set<string>()
    const visit = (file: string) => {
      if (seen.has(file)) return
      seen.add(file)
      const source = readFileSync(file, 'utf8')
      for (const [, spec] of source.matchAll(/^(?:import|export)[^'"]*from\s+'(\.[^']+)'/gm)) {
        expect(spec, file).not.toMatch(/\.svelte(\.ts)?$/)
        const next = resolve(dirname(file), spec!)
        visit(/\.m?[jt]s$/.test(next) ? next : `${next}.ts`)
      }
    }
    visit(resolve(dirname(fileURLToPath(import.meta.url)), 'model.ts'))
    expect(seen.size).toBeGreaterThan(3)
  })

  it('model entry carries what the style engine reads', () => {
    // docs/spec/stylepick.md, 5.7 and 5.8
    expect(model.NEUTRAL_FILTERS.brightness).toBeDefined()
    expect(model.LOOK_KEYS).toContain('generated')
    expect(model.LUCIDE_STROKE.bold).toBe(2.75)
    expect(model.ELEMENT_ROLES).toContain('title')
    expect(model.DECO_KINDS).toContain('drawing')
  })
})
