#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Web workers reach no Svelte file (docs/spec/architecture.md -> Dependency rules). Vite
// bundles each worker with config.worker.plugins, which have no Svelte plugin, so a .svelte
// file anywhere in a worker's graph fails the production build (build 18: the formats
// worker's PSD writer reached Sliders.svelte through layers/composite.ts).
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, posix, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  isShippedSource,
  listWorkspaces,
  resolveExport,
  resolveFile,
  sourceFiles,
  specifiers,
  stripComments,
} from './check-imports.mjs'

const SPAWN =
  /\bnew\s+(?:Shared)?Worker\s*\(\s*new\s+URL\s*\(\s*(['"`])([^'"`\n]+)\1\s*,\s*import\.meta\.url/g

/** The worker entries shipped source starts: `new Worker(new URL(…))` and `?worker` imports. */
export function workerEntries(root) {
  const entries = []
  for (const ws of listWorkspaces(root)) {
    for (const file of sourceFiles(root, ws.dir)) {
      if (!isShippedSource(file.slice(ws.dir.length + 1))) continue
      const text = readFileSync(join(root, file), 'utf8')
      // parsing every file costs seconds; both forms name a worker
      if (!text.includes('Worker') && !text.includes('?worker')) continue
      const code = stripComments(text)
      const found = []
      for (const m of code.matchAll(SPAWN)) {
        found.push({ spec: m[2], line: code.slice(0, m.index).split('\n').length })
      }
      for (const { spec, line } of specifiers(text)) {
        if (/\?(?:.*&)?(?:shared)?worker\b/.test(spec)) found.push({ spec, line })
      }
      for (const { spec, line } of found) {
        const entry = spec.startsWith('.') ? resolveFile(root, file, spec) : undefined
        if (entry) entries.push({ entry, from: `${file}:${line}` })
      }
    }
  }
  return entries.sort((a, b) => a.entry.localeCompare(b.entry) || a.from.localeCompare(b.from))
}

/** The files a relative import.meta.glob pattern (`*`, `**`, `{a,b}`) matches. */
function globFiles(root, from, pattern) {
  if (!pattern.startsWith('.')) return []
  const full = posix.normalize(posix.join(posix.dirname(from), pattern))
  const parts = full.split('/')
  const fixed = parts.findIndex((p) => /[*{]/.test(p))
  if (fixed < 0) return existsSync(join(root, full)) ? [full] : []
  if (fixed < 1) return []
  const re = new RegExp(
    '^' +
      full
        .replace(/[.+^$()|[\]\\]/g, '\\$&')
        .replace(/\*\*\/|\*\*|\*/g, (star) =>
          star === '**/' ? '(?:.*/)?' : star === '**' ? '.*' : '[^/]*',
        )
        .replace(/\{([^}]*)\}/g, (_, alts) => `(?:${alts.split(',').join('|')})`) +
      '$',
  )
  return sourceFiles(root, parts.slice(0, fixed).join('/')).filter((f) => re.test(f))
}

/**
 * For each worker entry that reaches a Svelte file, the chain of files from the entry to the
 * first one. Value imports only (static, import() and import.meta.glob), relative or through
 * a workspace package's exports. An import with a query is not followed: ?raw and ?url bundle
 * no module graph, and a ?worker import is checked as an entry of its own. A runes module
 * (`.svelte.ts`) counts as Svelte: the worker build leaves its runes uncompiled, so it builds
 * and then throws when it runs.
 */
export function findWorkerSvelte(root, entries = workerEntries(root)) {
  const workspaces = listWorkspaces(root)
  const target = (file, spec) => {
    if (spec.startsWith('.')) return resolveFile(root, file, spec)
    const ws = workspaces.find((w) => spec === w.name || spec.startsWith(`${w.name}/`))
    const path = ws && resolveExport(ws, spec)
    return path && existsSync(join(root, path)) && /\.[a-z]+$/.test(path) ? path : undefined
  }
  const imports = new Map()
  const importsOf = (file) => {
    if (!imports.has(file)) {
      const found = []
      // each import.meta.glob() call's patterns: the adjustment registry reached
      // Sliders.svelte through an eager glob
      const globs = new Map()
      for (const s of specifiers(readFileSync(join(root, file), 'utf8'))) {
        if (s.type || s.spec.includes('?')) continue
        if (s.glob) {
          if (!globs.has(s.at)) globs.set(s.at, { take: [], drop: [] })
          globs.get(s.at)[s.negated ? 'drop' : 'take'].push(s.spec)
        } else {
          const next = target(file, s.spec)
          if (next) found.push(next)
        }
      }
      for (const { take, drop } of globs.values()) {
        const dropped = new Set(drop.flatMap((p) => globFiles(root, file, p)))
        for (const p of take) found.push(...globFiles(root, file, p).filter((f) => !dropped.has(f)))
      }
      imports.set(file, found)
    }
    return imports.get(file)
  }
  const problems = []
  const done = new Set()
  for (const { entry, from } of entries) {
    if (done.has(entry)) continue
    done.add(entry)
    const parent = new Map([[entry, null]])
    const queue = [entry]
    let found
    while (queue.length && !found) {
      const file = queue.shift()
      if (/\.svelte(?:\.[cm]?[jt]s)?$/.test(file)) {
        found = file
        break
      }
      if (!/\.(ts|tsx|mts|js|mjs)$/.test(file)) continue
      for (const next of importsOf(file)) {
        if (!parent.has(next)) {
          parent.set(next, file)
          queue.push(next)
        }
      }
    }
    if (!found) continue
    const chain = []
    for (let f = found; f; f = parent.get(f)) chain.unshift(f)
    problems.push({ entry, from, chain })
  }
  return problems
}

function main() {
  const root =
    process.env.GLADOFFICE_CHECK_ROOT ?? resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const entries = workerEntries(root)
  const problems = findWorkerSvelte(root, entries)
  for (const p of problems) console.error(`${p.from}: worker ${p.chain.join(' -> ')}`)
  if (problems.length) {
    console.error(
      `check:worker-imports: ${problems.length} web worker(s) reach a Svelte file, which the worker build cannot bundle; move the shared code into a module without UI imports (docs/spec/architecture.md -> Dependency rules).`,
    )
    process.exit(1)
  }
  console.log(`check:worker-imports: ${entries.length} web worker entries reach no Svelte file.`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
