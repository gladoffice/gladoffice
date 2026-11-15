// SPDX-License-Identifier: Apache-2.0
// AGENTS.md (UI rules) and docs/spec/editors.md (Animate panel): the Sparkles icon means AI
// only. Animation uses the running-figure icon (packages/artboard/src/components/ui/animate-icon.ts).
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(__dirname, '../../..')
/** the AI controls allowed to show Sparkles (repository paths) */
const AI_FILES = new Set(['packages/artboard/src/components/dialogs/ExportHtmlOptions.svelte'])
const SKIP = new Set(['node_modules', 'dist', 'build', 'generated', '.svelte-kit', 'fixtures'])
/** an import of a lucide sparkle icon: `Sparkles`, `Sparkle`, `WandSparkles`, `lucide/icons/sparkles` */
const LUCIDE_IMPORT =
  /import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*['"](?:@lucide\/[\w-]+|lucide(?:-[\w-]+)?)['"]/g
const SPARKLE_NAME = /\b\w*Sparkles?\w*\b/
const LUCIDE_PATH = /from\s*['"][^'"]*lucide[^'"]*\/sparkles?[^'"]*['"]/

function sources(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || SKIP.has(entry.name)) continue
    const path = join(dir, entry.name)
    if (entry.isDirectory()) sources(path, out)
    else if (/\.(ts|tsx|js|mjs|svelte|astro)$/.test(entry.name) && !/\.test\./.test(entry.name))
      out.push(path)
  }
  return out
}

describe('Sparkles means AI only', () => {
  it('no lucide sparkle icon is imported outside the AI controls', () => {
    const found: string[] = []
    for (const top of ['apps', 'packages'])
      for (const file of sources(join(ROOT, top))) {
        const repoPath = relative(ROOT, file).split(sep).join('/')
        if (AI_FILES.has(repoPath)) continue
        const text = readFileSync(file, 'utf8')
        if (!text.includes('parkle')) continue
        for (const match of text.matchAll(LUCIDE_IMPORT))
          if (SPARKLE_NAME.test(match[1]!)) found.push(repoPath)
        if (LUCIDE_PATH.test(text)) found.push(repoPath)
      }
    expect(found).toEqual([])
  })

  it('the featured icons of the Elements panel offer no sparkle', () => {
    const text = readFileSync(
      join(ROOT, 'packages/artboard/src/components/panels/featuredIcons.ts'),
      'utf8',
    )
    expect(text).not.toMatch(/'\w*Sparkles?\w*'/)
  })

  it('the Animate tab draws the running figure', () => {
    const text = readFileSync(join(ROOT, 'packages/artboard/src/components/panels/tabs.ts'), 'utf8')
    expect(text).toMatch(/id: 'animate'[^}]*icon: AnimateIcon/)
  })
})
