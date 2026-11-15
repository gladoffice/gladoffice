#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Dependency rules between workspaces (docs/spec/architecture.md -> Dependency rules).
//
// Default mode: a workspace (apps/*, packages/*) imports another only through its
// package exports. A relative specifier that resolves outside the importing
// workspace's own directory is refused. Checked forms: static and dynamic imports,
// re-exports, require(), vi.mock()/vi.doMock()/vi.importActual() and
// import.meta.glob(), with any ?raw/?url suffix.
//
// --cycles: the graph of @gladoffice/* imports between workspaces, built from the
// import statements and, as a second view, from package.json dependencies. Every
// cycle is printed; a cycle with an edge not in KNOWN_CYCLE_EDGES fails the check.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const SOURCE = /\.(ts|tsx|mts|cts|js|mjs|cjs|svelte|astro)$/
const SKIP_DIRS = new Set([
  'node_modules',
  'dist',
  '.astro',
  '.svelte-kit',
  'coverage',
  'target',
  'test-results',
])

// Relative imports that may leave their workspace, grouped by what they reach. `from`
// and `target` are repository-relative prefixes (a directory ends in '/') of the
// importing file and of the file it reaches; an entry with both needs both to match.
const TAILWIND = 'after the Tailwind merge'
const ENGINE = 'engine internals; no export edits to upstream'
const VITE_CONFIG = 'loaded by the Vite config, which bundles only relative imports'

export const ALLOWED = [
  // packages/artboard and apps/pdf change in the Tailwind merge; their imports and the
  // artboard files others reach move to package exports after it (one entry per folder)
  { from: 'packages/artboard/', reason: TAILWIND },
  { from: 'apps/pdf/', reason: TAILWIND },
  { target: 'packages/artboard/src/agent/', reason: TAILWIND },
  { target: 'packages/artboard/src/animation/', reason: TAILWIND },
  { target: 'packages/artboard/src/chart/', reason: TAILWIND },
  { target: 'packages/artboard/src/components/', reason: TAILWIND },
  { target: 'packages/artboard/src/data/', reason: TAILWIND },
  { target: 'packages/artboard/src/export/', reason: TAILWIND },
  { target: 'packages/artboard/src/fonts/', reason: TAILWIND },
  { target: 'packages/artboard/src/gallery/', reason: TAILWIND },
  { target: 'packages/artboard/src/i18n/', reason: TAILWIND },
  { target: 'packages/artboard/src/island.ts', reason: TAILWIND },
  { target: 'packages/artboard/src/keep/', reason: TAILWIND },
  { target: 'packages/artboard/src/layout/', reason: TAILWIND },
  { target: 'packages/artboard/src/layouts/', reason: TAILWIND },
  { target: 'packages/artboard/src/masters/', reason: TAILWIND },
  { target: 'packages/artboard/src/media/', reason: TAILWIND },
  { target: 'packages/artboard/src/restyle/', reason: TAILWIND },
  { target: 'packages/artboard/src/roles', reason: TAILWIND },
  { target: 'packages/artboard/src/search/', reason: TAILWIND },
  { target: 'packages/artboard/src/sound/', reason: TAILWIND },
  { target: 'packages/artboard/src/store/', reason: TAILWIND },
  { target: 'packages/artboard/src/stylepicker/', reason: TAILWIND },
  { target: 'packages/artboard/src/text/', reason: TAILWIND },
  { target: 'packages/artboard/src/types', reason: TAILWIND },
  { target: 'packages/artboard/src/utils/', reason: TAILWIND },
  { target: 'packages/artboard/src/video/', reason: TAILWIND },
  // the upstream engines keep their exports as GenOffice has them
  { from: 'packages/pdf2docx/', reason: ENGINE },
  { target: 'packages/docx-engine/tests/helpers/', reason: ENGINE },
  { target: 'packages/pdf2docx/src/ocr-vision', reason: ENGINE },
  { target: 'packages/xlsx-wasm/generated/', reason: ENGINE },
  // Vite bundles a config's relative imports but leaves package imports to Node, which
  // cannot load our extensionless TypeScript imports: config code stays relative
  { from: 'apps/web/vite.config.ts', reason: VITE_CONFIG },
  { from: 'apps/web/config/', reason: VITE_CONFIG },
  { from: 'packages/ai-web/tests/browser/vite.config.ts', reason: VITE_CONFIG },
  // import.meta.glob takes relative or root paths only, not package names
  { from: 'apps/web/src/editor-runtime.ts', reason: 'import.meta.glob takes no package names' },
  // the CLI's esbuild raw-text plugin reads a ?raw path relative to the importing file
  {
    from: 'packages/cli/src/design-page.ts',
    target: 'packages/artboard/src/styles.css',
    reason: 'the CLI page bundle reads ?raw files by relative path',
  },
  // repository-level tools and fixtures: not workspaces, so they have no package to import
  { target: 'tools/', reason: 'repository-level tool, not a workspace' },
  { target: 'fixtures/', reason: 'repository-level fixture, not a workspace' },
  // a third-party file read as text through import.meta.glob (apps/code/src/math.ts)
  { target: 'node_modules/katex/dist/', reason: 'third-party stylesheet loaded lazily' },
]

// The package edges ("a -> b") that lie on today's cycles; a cycle made only of these is
// known, so a new cycle needs a new edge. Most run through @gladoffice/artboard and go with
// the artboard inversion; the rest were hidden behind relative imports until check:imports
// turned them into package imports. The list only shrinks and is emptied for good
// (docs/spec/architecture.md -> Dependency rules).
export const KNOWN_CYCLE_EDGES = [
  '@gladoffice/ai-web -> @gladoffice/web',
  '@gladoffice/artboard -> @gladoffice/ai-web',
  '@gladoffice/artboard -> @gladoffice/image-editor',
  '@gladoffice/artboard -> @gladoffice/pptx-artboard',
  '@gladoffice/artboard -> @gladoffice/svg',
  '@gladoffice/artboard -> @gladoffice/templates',
  '@gladoffice/docs -> @gladoffice/ai-web',
  '@gladoffice/docs -> @gladoffice/image-editor',
  '@gladoffice/docs -> @gladoffice/stylepick',
  '@gladoffice/docs -> @gladoffice/svg',
  '@gladoffice/docs -> @gladoffice/templates',
  '@gladoffice/docs -> @gladoffice/web',
  '@gladoffice/fonts -> @gladoffice/pdf-text',
  '@gladoffice/image-editor -> @gladoffice/templates',
  '@gladoffice/pdf -> @gladoffice/ai-web',
  '@gladoffice/pdf -> @gladoffice/image-editor',
  '@gladoffice/pdf-text -> @gladoffice/fonts',
  '@gladoffice/pptx-artboard -> @gladoffice/artboard',
  '@gladoffice/sheets -> @gladoffice/ai-web',
  '@gladoffice/sheets -> @gladoffice/image-editor',
  '@gladoffice/stylepick -> @gladoffice/artboard',
  '@gladoffice/stylepick -> @gladoffice/styles-site',
  '@gladoffice/styles-site -> @gladoffice/artboard',
  '@gladoffice/styles-site -> @gladoffice/stylepick',
  '@gladoffice/styles-site -> @gladoffice/templates',
  '@gladoffice/styles-site -> @gladoffice/web',
  '@gladoffice/svg -> @gladoffice/artboard',
  '@gladoffice/templates -> @gladoffice/artboard',
  '@gladoffice/templates -> @gladoffice/stylepick',
  '@gladoffice/templates -> gladoffice',
  '@gladoffice/viewer-paged -> @gladoffice/image-editor',
  '@gladoffice/web -> @gladoffice/ai-web',
  '@gladoffice/web -> @gladoffice/artboard',
  '@gladoffice/web -> @gladoffice/docs',
  '@gladoffice/web -> @gladoffice/image-editor',
  '@gladoffice/web -> @gladoffice/pdf',
  '@gladoffice/web -> @gladoffice/sheets',
  '@gladoffice/web -> @gladoffice/stylepick',
  '@gladoffice/web -> @gladoffice/styles-site',
  '@gladoffice/web -> @gladoffice/svg',
  '@gladoffice/web -> @gladoffice/templates',
  '@gladoffice/web -> @gladoffice/viewer-paged',
  'gladoffice -> @gladoffice/artboard',
  'gladoffice -> @gladoffice/image-editor',
  'gladoffice -> @gladoffice/pptx-artboard',
  'gladoffice -> @gladoffice/stylepick',
  'gladoffice -> @gladoffice/svg',
  'gladoffice -> @gladoffice/templates',
  'gladoffice -> @gladoffice/viewer-paged',
  'gladoffice -> @gladoffice/web',
]

/** True when every edge of a cycle ("a -> b -> a") is in `knownEdges`. */
export function isKnownCycle(cycle, knownEdges) {
  const nodes = cycle.split(' -> ')
  return nodes.slice(1).every((to, i) => knownEdges.has(`${nodes[i]} -> ${to}`))
}

const toPosix = (p) => p.split(sep).join('/')

/** Workspace directories (relative, posix) with their package names. */
export function listWorkspaces(root) {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const globs = Array.isArray(pkg.workspaces) ? pkg.workspaces : (pkg.workspaces?.packages ?? [])
  const out = []
  for (const glob of globs) {
    if (!glob.endsWith('/*')) throw new Error(`unsupported workspace pattern ${glob}`)
    const base = glob.slice(0, -2)
    if (!existsSync(join(root, base))) continue
    for (const name of readdirSync(join(root, base)).sort()) {
      const file = join(root, base, name, 'package.json')
      if (!existsSync(file)) continue
      const json = JSON.parse(readFileSync(file, 'utf8'))
      out.push({ dir: `${base}/${name}`, name: json.name, json })
    }
  }
  return out
}

function walk(root, dir, out) {
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const rel = dir ? `${dir}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(root, rel, out)
    } else if (SOURCE.test(entry.name)) out.push(rel)
  }
}

const tracked = new Map()

/** Source files under `dir` (relative, posix): tracked files in a git checkout, else a walk. */
function sourceFiles(root, dir) {
  if (!tracked.has(root)) {
    const git = existsSync(join(root, '.git'))
      ? spawnSync('git', ['ls-files'], {
          cwd: root,
          encoding: 'utf8',
          maxBuffer: 256 * 1024 * 1024,
        })
      : null
    tracked.set(
      root,
      git?.status === 0
        ? git.stdout
            .split('\n')
            .filter((f) => SOURCE.test(f) && !f.split('/').some((part) => SKIP_DIRS.has(part)))
        : null,
    )
  }
  const files = tracked.get(root)
  if (files) {
    // a sparse worktree leaves some tracked files out
    return files.filter((f) => f.startsWith(`${dir}/`) && existsSync(join(root, f)))
  }
  const out = []
  if (existsSync(join(root, dir))) walk(root, dir, out)
  return out
}

/** Comments out, string contents kept: block comments and whole-line // comments. */
function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/^\s*\/\/.*$/gm, '')
}

const STRING = String.raw`(['"\x60])([^'"\x60\n]+)\1`
const PATTERNS = [
  new RegExp(String.raw`\b(?:import|export)\s[^;'"\x60]*?\bfrom\s*${STRING}`, 'g'),
  new RegExp(String.raw`\bimport\s*${STRING}`, 'g'),
  new RegExp(String.raw`\bimport\s*\(\s*${STRING}`, 'g'),
  new RegExp(String.raw`\brequire\s*\(\s*${STRING}`, 'g'),
  new RegExp(
    String.raw`\bvi\.(?:mock|doMock|unmock|importActual|importMock)\s*\(\s*${STRING}`,
    'g',
  ),
]
const GLOB = /\bimport\.meta\.glob(?:<[^>]*>)?\s*\(\s*(\[[^\]]*\]|(['"`])[^'"`\n]+\2)/g

/** Every module specifier in a source text, in order of appearance. */
export function specifiers(text) {
  const code = stripComments(text)
  const found = []
  for (const re of PATTERNS) {
    for (const m of code.matchAll(re)) found.push({ index: m.index, spec: m[2], glob: false })
  }
  for (const m of code.matchAll(GLOB)) {
    for (const s of m[1].matchAll(/(['"`])([^'"`\n]+)\1/g)) {
      found.push({ index: m.index, spec: s[2].replace(/^!/, ''), glob: true })
    }
  }
  found.sort((a, b) => a.index - b.index)
  const line = (i) => code.slice(0, i).split('\n').length
  return found.map(({ index, spec, glob }) => ({ line: line(index), spec, glob }))
}

// a folder entry ('a/b/') also covers an import of the folder itself (its index)
const matches = (prefix, path) =>
  prefix === undefined ||
  path === prefix ||
  (prefix.endsWith('/') && (path.startsWith(prefix) || path === prefix.slice(0, -1)))

function allowed(file, target, allow) {
  return allow.find((a) => matches(a.from, file) && matches(a.target, target))
}

/** Relative specifiers that resolve outside the importing file's workspace. */
export function findViolations(root, { allow = ALLOWED } = {}) {
  const violations = []
  const exempt = []
  for (const ws of listWorkspaces(root)) {
    const wsAbs = resolve(root, ws.dir)
    for (const file of sourceFiles(root, ws.dir)) {
      const text = readFileSync(join(root, file), 'utf8')
      for (const { line, spec, glob } of specifiers(text)) {
        if (!spec.startsWith('./') && !spec.startsWith('../')) continue
        let path = spec.replace(/[?#].*$/, '')
        if (glob) path = path.replace(/[*{].*$/, '')
        const target = resolve(dirname(join(root, file)), path)
        if (target === wsAbs || target.startsWith(wsAbs + sep)) continue
        const hit = { file, line, spec, target: toPosix(relative(root, target)) }
        const rule = allowed(file, hit.target, allow)
        if (rule) exempt.push({ ...hit, reason: rule.reason })
        else violations.push(hit)
      }
    }
  }
  return { violations, exempt }
}

const DEP_FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']

/** Edges between workspace packages: from import statements and from package.json. */
export function packageGraphs(root) {
  const workspaces = listWorkspaces(root)
  const names = new Set(workspaces.map((w) => w.name))
  const imports = new Map()
  const manifests = new Map()
  for (const ws of workspaces) {
    const fromImports = new Set()
    for (const file of sourceFiles(root, ws.dir)) {
      for (const { spec } of specifiers(readFileSync(join(root, file), 'utf8'))) {
        const m = /^(@[^/]+\/[^/?#]+|[^@./][^/?#]*)/.exec(spec)
        if (m && names.has(m[1]) && m[1] !== ws.name) fromImports.add(m[1])
      }
    }
    imports.set(ws.name, fromImports)
    const fromManifest = new Set()
    for (const field of DEP_FIELDS) {
      for (const dep of Object.keys(ws.json[field] ?? {})) {
        if (names.has(dep) && dep !== ws.name) fromManifest.add(dep)
      }
    }
    manifests.set(ws.name, fromManifest)
  }
  return { imports, manifests }
}

/** Strongly connected components with more than one node (Tarjan). */
export function stronglyConnected(graph) {
  let index = 0
  const stack = []
  const meta = new Map()
  const out = []
  const visit = (v) => {
    meta.set(v, { index, low: index, onStack: true })
    index++
    stack.push(v)
    for (const w of graph.get(v) ?? []) {
      if (!meta.has(w)) {
        visit(w)
        meta.get(v).low = Math.min(meta.get(v).low, meta.get(w).low)
      } else if (meta.get(w).onStack) {
        meta.get(v).low = Math.min(meta.get(v).low, meta.get(w).index)
      }
    }
    if (meta.get(v).low === meta.get(v).index) {
      const scc = []
      let w
      do {
        w = stack.pop()
        meta.get(w).onStack = false
        scc.push(w)
      } while (w !== v)
      if (scc.length > 1) out.push(scc.sort())
    }
  }
  for (const v of [...graph.keys()].sort()) if (!meta.has(v)) visit(v)
  return out
}

/** Every elementary cycle, each written from its smallest package name ("a -> b -> a"). */
export function findCycles(graph, limit = 10000) {
  const cycles = []
  for (const scc of stronglyConnected(graph)) {
    const inScc = new Set(scc)
    for (const start of scc) {
      // cycles whose smallest node is `start`: walk only through larger nodes
      const path = [start]
      const onPath = new Set(path)
      const step = (v) => {
        for (const w of [...(graph.get(v) ?? [])].sort()) {
          if (!inScc.has(w) || w < start) continue
          if (w === start) {
            cycles.push([...path, start].join(' -> '))
            if (cycles.length >= limit) throw new Error(`more than ${limit} cycles`)
          } else if (!onPath.has(w)) {
            path.push(w)
            onPath.add(w)
            step(w)
            path.pop()
            onPath.delete(w)
          }
        }
      }
      step(start)
    }
  }
  return cycles.sort()
}

function main(argv) {
  const root =
    process.env.GLADOFFICE_CHECK_ROOT ?? resolve(dirname(fileURLToPath(import.meta.url)), '..')
  if (argv.includes('--cycles')) {
    const { imports, manifests } = packageGraphs(root)
    const known = new Set(KNOWN_CYCLE_EDGES)
    const newEdges = new Set()
    for (const [label, graph] of [
      ['import statements', imports],
      ['package.json dependencies', manifests],
    ]) {
      const cycles = findCycles(graph)
      console.log(`Package cycles from ${label}: ${cycles.length}`)
      for (const c of cycles) {
        const isKnown = isKnownCycle(c, known)
        if (!isKnown) {
          const nodes = c.split(' -> ')
          for (let i = 1; i < nodes.length; i++) {
            const edge = `${nodes[i - 1]} -> ${nodes[i]}`
            if (!known.has(edge)) newEdges.add(edge)
          }
        }
        console.log(`  ${isKnown ? 'known' : 'NEW  '} ${c}`)
      }
    }
    if (newEdges.size) {
      console.error(
        `New edges on a cycle:\n${[...newEdges]
          .sort()
          .map((e) => `  ${e}`)
          .join('\n')}`,
      )
      console.error(
        'check:cycles: packages must form no dependency cycles (docs/spec/architecture.md -> Dependency rules).',
      )
      process.exit(1)
    }
    return
  }
  const { violations, exempt } = findViolations(root)
  if (argv.includes('--verbose')) {
    for (const e of exempt) console.log(`allowed ${e.file}:${e.line} ${e.spec} (${e.reason})`)
  }
  if (violations.length) {
    for (const v of violations) console.error(`${v.file}:${v.line}: ${v.spec} -> ${v.target}`)
    console.error(
      `check:imports: ${violations.length} relative import(s) leave their workspace; import the package through its exports instead (docs/spec/architecture.md -> Dependency rules).`,
    )
    process.exit(1)
  }
  console.log(`check:imports: no relative import leaves its workspace (${exempt.length} allowed).`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main(process.argv.slice(2))
