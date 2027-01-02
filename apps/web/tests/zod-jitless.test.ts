// SPDX-License-Identifier: Apache-2.0
import { existsSync, readFileSync, statSync } from 'node:fs'
import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => vi.unstubAllGlobals())

it('zod parses without making code from strings', async () => {
  // a CSP without 'unsafe-eval' reports every `new Function`, even one caught
  const made: unknown[] = []
  const RealFunction = Function
  vi.stubGlobal(
    'Function',
    new Proxy(RealFunction, {
      construct(target, args) {
        made.push(args)
        return Reflect.construct(target, args)
      },
    }),
  )
  await import('@gladoffice/platform/zod-jitless')
  const { z } = await import('zod')
  const schema = z.object({ a: z.number(), b: z.object({ c: z.string() }) })
  expect(schema.parse({ a: 1, b: { c: 'x' } })).toEqual({ a: 1, b: { c: 'x' } })
  expect(made).toEqual([])
})

// The shell migrates preferences before the connection policy reads the allowed hosts.
const POLICY = '@gladoffice/platform/trusted-types-default'
const MIGRATION = './settings/migrate-on-startup'
const CONNECT = './connect-meta'
const SRC = new URL('../src/', import.meta.url)
const ROOT = new URL('../../../', import.meta.url)

/** The file an import names: relative, or a `@gladoffice/<pkg>/<subpath>` export */
function resolveImport(spec: string, from: URL): URL | undefined {
  if (spec.startsWith('.')) {
    for (const ext of ['', '.ts', '.js', '/index.ts']) {
      const url = new URL(spec + ext, from)
      if (existsSync(url) && statSync(url).isFile()) return url
    }
    throw new Error(`cannot resolve ${spec} from ${from}`)
  }
  const m = /^@gladoffice\/([^/]+)(\/.*)?$/.exec(spec)
  if (!m) return undefined
  const pkgDir = new URL(`packages/${m[1]}/`, ROOT)
  const pkg = JSON.parse(readFileSync(new URL('package.json', pkgDir), 'utf8'))
  const target = pkg.exports?.[`.${m[2] ?? ''}`]
  if (typeof target !== 'string') throw new Error(`no string export for ${spec}`)
  return new URL(target, pkgDir)
}

/** Every bare package a module reaches through its static imports */
function packagesReached(file: URL, seen = new Set<string>(), out = new Set<string>()) {
  if (seen.has(file.href)) return out
  seen.add(file.href)
  const source = readFileSync(file, 'utf8')
  for (const [, spec] of source.matchAll(
    /^\s*(?:import|export)\b(?!\s+type\b)[^'"]*?(?:from\s*)?['"]([^'"]+)['"]/gm,
  )) {
    const next = resolveImport(spec, file)
    if (next) packagesReached(next, seen, out)
    else out.add(spec)
  }
  return out
}

it('the shell, the editor frame and the workers with zod disable its JIT before anything else', () => {
  for (const entry of ['main.ts', 'editor-runtime.ts']) {
    const source = readFileSync(new URL(entry, SRC), 'utf8')
    const imports = [...source.matchAll(/^import .*$/gm)].map((m) => m[0])
    const before = entry === 'main.ts' ? [POLICY, MIGRATION, CONNECT] : [POLICY, CONNECT]
    expect(imports.slice(0, before.length + 1), entry).toEqual([
      ...before.map((spec) => `import '${spec}'`),
      "import '@gladoffice/platform/zod-jitless'",
    ])
  }
  // a worker has a global of its own, so the page's setting does not reach it
  for (const worker of ['sheets/src/web/engine.worker.ts', 'music/src/import-worker.ts']) {
    const source = readFileSync(new URL(`apps/${worker}`, ROOT), 'utf8')
    expect(source.match(/^import .*$/m)?.[0], worker).toBe(
      "import '@gladoffice/platform/zod-jitless'",
    )
  }
  for (const spec of [POLICY, MIGRATION, CONNECT]) {
    const reached = [...packagesReached(resolveImport(spec, SRC)!)]
    expect(
      reached.filter((p) => p === 'zod' || p.startsWith('zod/')),
      spec,
    ).toEqual([])
  }
})
