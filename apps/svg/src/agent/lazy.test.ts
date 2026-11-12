// SPDX-License-Identifier: Apache-2.0
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { createBlankProject } from '../model/factories'
import { Editor } from '../store/editor.svelte'
import { createLazySvgAgentSurface } from './lazy'

// counts the surfaces made, so the test sees when the module is first used
const made = vi.hoisted(() => ({ count: 0 }))
vi.mock('./surface', async (original) => {
  const real = await original<typeof import('./surface')>()
  return {
    ...real,
    createSvgAgentSurface: (options: Parameters<typeof real.createSvgAgentSurface>[0]) => {
      made.count++
      return real.createSvgAgentSurface(options)
    },
  }
})

const src = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** The editor's modules a static import reaches from `entry` (dynamic imports are left out). */
function staticGraph(entry: string): Set<string> {
  const seen = new Set<string>()
  const visit = (file: string) => {
    if (seen.has(file)) return
    seen.add(file)
    const source = readFileSync(file, 'utf8')
    const imports = source.matchAll(
      /^\s*(?:import|export)\s+(?!type\b)(?:[^'"]*?\sfrom\s+)?['"](\.[^'"]+)['"]/gm,
    )
    for (const [, spec] of imports) {
      const base = resolve(dirname(file), spec!)
      const found = [base, `${base}.ts`, `${base}.svelte.ts`, join(base, 'index.ts')].find(
        (candidate) => existsSync(candidate) && !candidate.endsWith('/'),
      )
      if (found && /\.(ts|svelte)$/.test(found)) visit(found)
    }
  }
  visit(entry)
  return new Set([...seen].map((file) => relative(src, file)))
}

describe('lazy svg agent surface', () => {
  it("the svg agent surface loads on first use and stays out of the editor's first chunk", async () => {
    // nothing of the surface, the catalog, the guide or the clipper is a static import of the editor
    const graph = staticGraph(join(src, 'mount.ts'))
    expect(graph.size).toBeGreaterThan(40)
    expect(graph.has('App.svelte')).toBe(true)
    expect(graph.has('agent/lazy.ts')).toBe(true)
    const agent = [...graph].filter((file) => file.startsWith('agent/'))
    expect(agent).toEqual(['agent/lazy.ts'])

    const editor = new Editor({ project: createBlankProject() })
    const surface = createLazySvgAgentSurface({ editor })
    // nothing is made until the first request
    expect(made.count).toBe(0)
    const context = await surface.inspect({})
    expect(context.ok).toBe(true)
    expect(made.count).toBe(1)
    await surface.inspect({})
    expect(made.count).toBe(1)
    surface.dispose()
    expect(await surface.inspect({})).toMatchObject({ ok: false, code: 'disposed' })
  }, 30_000) // the first use imports the whole surface module cold

  it('a surface that failed to load is loaded again on the next use', async () => {
    vi.resetModules()
    vi.doMock('./surface', () => {
      throw new Error('offline')
    })
    const lazy = await import('./lazy')
    const editor = new Editor({ project: createBlankProject() })
    const surface = lazy.createLazySvgAgentSurface({ editor })
    await expect(surface.inspect({})).rejects.toThrow()
    vi.doUnmock('./surface')
    expect((await surface.inspect({})).ok).toBe(true)
    surface.dispose()
  }, 30_000)
})
