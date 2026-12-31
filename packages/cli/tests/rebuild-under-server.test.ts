// SPDX-License-Identifier: Apache-2.0
// A rebuild under a running MCP server (docs/spec/agent-connector.md, Startup): the modules the
// entry loads with import() have fixed file names, and the previous build's chunks stay.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PDF_FALLBACK_FAMILIES } from '../src/bundled-font-families.mjs'
import { tempDir } from './helpers'
import { assets, entryOnlyIfComplete, esbuildOptions, lazyEntries, staleChunks } from '../build.mjs'

const src = resolve(__dirname, '..', 'src')

describe('a rebuild under a running server', () => {
  it('a clean CLI build identifies missing font inputs and accepts an absent optional CJK directory', () => {
    const hosted = tempDir()
    expect(() => assets(hosted)).toThrow('bun run assets:fetch')
    writeFileSync(join(hosted, 'manifest.json'), '{"families":{}}')
    const paths = assets(hosted).map(([, to]: string[]) => to)
    expect(paths).toContain('pdf-fonts/NotoSans-Regular.ttf')
    expect(paths.some((to: string) => to.startsWith('pdf-fonts/notosanssc/'))).toBe(false)
    // a release build (prepack) never ships without a carried family
    expect(() => assets(hosted, true)).toThrow(`Missing ${join(hosted, 'notosans', 'faces.json')}.`)
    // the Hebrew and Arabic faces travel with the bundle for score PDFs offline
    for (const slug of ['heebo', 'notosansarabic', 'sourceserif4']) {
      mkdirSync(join(hosted, slug))
      writeFileSync(join(hosted, slug, 'faces.json'), '{}')
    }
    const withScripts = assets(hosted).map(([, to]: string[]) => to)
    expect(withScripts).toContain('pdf-fonts/heebo/faces.json')
    expect(withScripts).toContain('pdf-fonts/notosansarabic/faces.json')
    expect(withScripts).toContain('pdf-fonts/sourceserif4/faces.json')
  })

  it('a release build names the font file a partial asset checkout lacks', () => {
    const hosted = tempDir()
    writeFileSync(join(hosted, 'manifest.json'), '{"families":{}}')
    for (const slug of PDF_FALLBACK_FAMILIES) {
      mkdirSync(join(hosted, slug))
      writeFileSync(join(hosted, slug, 'faces.json'), '{"faces":[{"file":"a.woff2"}]}')
      if (slug !== 'heebo') writeFileSync(join(hosted, slug, 'a.woff2'), '')
    }
    expect(() => assets(hosted, true)).toThrow(`Missing ${join(hosted, 'heebo', 'a.woff2')}.`)
    // a dev build goes on without it
    expect(() => assets(hosted)).not.toThrow()
    writeFileSync(join(hosted, 'heebo', 'a.woff2'), '')
    expect(() => assets(hosted, true)).not.toThrow()
  })

  it('every font family the CLI package carries ships its OFL with the copyright line', () => {
    const licences = (assets() as string[][]).filter(([, to]) =>
      /^pdf-fonts\/[^/]+\/OFL\.txt$/.test(to!),
    )
    expect(licences.map(([, to]) => to)).toEqual(
      expect.arrayContaining(['pdf-fonts/heebo/OFL.txt', 'pdf-fonts/sourceserif4/OFL.txt']),
    )
    for (const [from, to] of licences)
      expect(readFileSync(from!, 'utf8').split('\n')[0], to).toMatch(/^Copyright /)
  })

  it('every module the entry loads lazily is an entry with a fixed name', () => {
    const entries = lazyEntries() as Record<string, string>
    const commands = join(src, 'commands')
    // every import('./x') or import('../x/y') in a command's definition (not its -run module)
    const lazy = readdirSync(commands)
      .filter((f) => f.endsWith('.ts') && !f.endsWith('-run.ts'))
      .flatMap((f) =>
        [
          ...readFileSync(join(commands, f), 'utf8').matchAll(
            /import\(\s*'(\.{1,2}\/[^']+)'\s*\)/g,
          ),
        ].map((m) => resolve(commands, `${m[1]}.ts`)),
      )
    expect(lazy.length).toBeGreaterThan(10)
    const targets = new Set(Object.values(entries).map((p) => resolve(p)))
    for (const file of lazy) expect(targets.has(file), file).toBe(true)
    for (const name of Object.keys(entries)) expect(name).toMatch(/^lazy-[a-z0-9-]+$/)
    expect(String(esbuildOptions().entryNames)).not.toContain('[hash]')
  })

  it("a rebuild keeps the previous build's chunks and removes older ones", () => {
    const files = [
      'gladoffice.mjs',
      'lazy-commands-audio-run.mjs',
      'chunk-NEW1.mjs',
      'chunk-OLD1.mjs',
      'chunk-OLDER1.mjs',
      'lazy-commands-gone-run.mjs',
      'gladoffice.cjs',
      'mcp-schemas.json',
    ]
    const written = ['gladoffice.mjs', 'lazy-commands-audio-run.mjs', 'chunk-NEW1.mjs']
    const previous = ['gladoffice.mjs', 'lazy-commands-audio-run.mjs', 'chunk-OLD1.mjs']
    expect(staleChunks(files, written, previous).sort()).toEqual([
      'chunk-OLDER1.mjs',
      'gladoffice.cjs',
      'lazy-commands-gone-run.mjs',
    ])
  })

  it('a build that fails halfway leaves no entry, so the next start builds again', async () => {
    const entry = join(tempDir(), 'gladoffice.mjs')
    const halfway = async () => {
      writeFileSync(entry, 'export function main() {}')
      throw new Error('WASM notices require cargo metadata')
    }
    await expect(entryOnlyIfComplete(halfway, entry)).rejects.toThrow('cargo metadata')
    expect(existsSync(entry)).toBe(false)
    await entryOnlyIfComplete(async () => writeFileSync(entry, 'export function main() {}'), entry)
    expect(existsSync(entry)).toBe(true)
  })
})
