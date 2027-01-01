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
// --cycles: the graph of @gladoffice/* imports between workspaces, built from the value
// imports of shipped source only (no tests, test helpers, tools, scripts, dev harnesses or
// build configs; no `import type`). Every cycle is printed; a cycle with an edge not in
// KNOWN_CYCLE_EDGES fails the check. --types adds the cycles that also need type-only
// imports, --manifest those of the package.json dependencies; both only inform.
//
// --layers: the artboard's layers (ARTBOARD_LAYERS; docs/spec/architecture.md -> Artboard
// layers). Every export of @gladoffice/artboard is a UI or a lower (model or runtime) one;
// a lower export's value imports inside the package, static or import(), never reach a UI
// root; the consumers import only lower exports, and their relative imports into the
// package reach no UI root either (a test's are reported, not refused). FORBIDDEN_IMPORTS
// lists package imports a workspace never makes, tests included.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, posix, relative, resolve, sep } from 'node:path'
const relative_ = relative
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const SOURCE = /\.(ts|tsx|mts|cts|js|mjs|cjs|svelte|astro|css)$/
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
// importing file and of the file it reaches; an entry with both needs both to match, and
// one with `test` covers test files only.
const TAILWIND = 'after the Tailwind merge'
const ENGINE = 'engine internals; no export edits to upstream'
const GLOB_ONLY = 'import.meta.glob() takes no package names'
const TEST_HELPER = 'a test helper or fixture, not package API'
const VITE_CONFIG = 'loaded by the Vite config, which bundles only relative imports'
const NODE_SCRIPT = 'a script Node runs as it is imports a module file by its path'

export const ALLOWED = [
  // packages/artboard and apps/pdf change in the Tailwind merge; their own imports move to
  // package exports after it
  { from: 'packages/artboard/', reason: TAILWIND },
  { from: 'apps/pdf/', reason: TAILWIND },
  // the other workspaces reach artboard modules through its lower exports (--layers); what
  // stays relative is a Node script's import of a file by path and tests of modules no
  // export offers (the gallery's components, i18n, shelves, the editor store)
  { from: 'packages/templates/scripts/', target: 'packages/artboard/src/', reason: NODE_SCRIPT },
  { from: 'packages/templates/tools/', target: 'packages/artboard/src/', reason: NODE_SCRIPT },
  {
    from: 'packages/templates/src/',
    target: 'packages/artboard/src/',
    test: true,
    reason: TEST_HELPER,
  },
  { from: 'packages/stylepick/tests/', target: 'packages/artboard/src/', reason: TEST_HELPER },
  { from: 'packages/pptx-artboard/tests/', target: 'packages/artboard/src/', reason: TEST_HELPER },
  { from: 'apps/web/tests/', target: 'packages/artboard/src/', reason: TEST_HELPER },
  // the upstream engines keep their exports as GenOffice has them
  { from: 'packages/pdf2docx/', reason: ENGINE },
  {
    from: 'packages/ai-web/src/agent-attachments-office.ts',
    target: 'packages/file-parse/src/',
    reason: ENGINE,
  },
  { target: 'packages/docx-engine/tests/helpers/', reason: ENGINE },
  // Vite bundles a config's relative imports but leaves package imports to Node, which
  // cannot load our extensionless TypeScript imports: config code stays relative
  { from: 'apps/web/vite.config.ts', reason: VITE_CONFIG },
  { from: 'apps/web/config/', reason: VITE_CONFIG },
  { from: 'packages/ai-web/tests/browser/vite.config.ts', reason: VITE_CONFIG },
  // import.meta.glob() takes relative or root paths only, never a package name
  { from: 'apps/web/src/editor-runtime.ts', glob: true, reason: GLOB_ONLY },
  {
    from: 'apps/music/src/render-worker.ts',
    target: 'packages/music-core/models/',
    glob: true,
    reason: GLOB_ONLY,
  },
  {
    from: 'apps/web/src/tools/dates/place.svelte.ts',
    target: 'packages/tools-core/src/holidays/data/',
    glob: true,
    reason: GLOB_ONLY,
  },
  {
    from: 'packages/music-library/src/data-source.ts',
    target: 'packages/music-core/models/',
    glob: true,
    reason: GLOB_ONLY,
  },
  {
    from: 'apps/scene3d/tests/editmode.test.ts',
    target: 'packages/scene3d-core/src/',
    glob: true,
    reason: GLOB_ONLY,
  },
  // test helpers and fixtures of another workspace stay relative: they are no package API
  { target: 'packages/audio-core/tests/', reason: TEST_HELPER },
  { target: 'packages/cloud-storage/tests/', reason: TEST_HELPER },
  { target: 'packages/site-content/tests/', reason: TEST_HELPER },
  { target: 'packages/cutout/tests/', reason: TEST_HELPER },
  { target: 'packages/fonts/tests/', reason: TEST_HELPER },
  { target: 'packages/platform/tests/', reason: TEST_HELPER },
  { target: 'packages/pptx-engine/tests/', reason: TEST_HELPER },
  { target: 'packages/ui/tests/command-guard', reason: TEST_HELPER },
  { target: 'packages/ui/tests/key-event', reason: TEST_HELPER },
  { target: 'packages/scene3d-core/tests/', reason: TEST_HELPER },
  { target: 'packages/music-library/library/pieces/', reason: TEST_HELPER },
  { target: 'packages/stylepick/tools/prompts/translate', reason: TEST_HELPER },
  { target: 'packages/stylepick/tools/prompts/translate-core', reason: TEST_HELPER },
  { target: 'packages/stylepick/tools/engine/build-static', reason: TEST_HELPER },
  // repository-level tools and fixtures: not workspaces, so they have no package to import
  { target: 'tools/', reason: 'repository-level tool, not a workspace' },
  { target: 'fixtures/', reason: 'repository-level fixture, not a workspace' },
  // a third-party file read as text through import.meta.glob (apps/code/src/math.ts)
  { target: 'node_modules/katex/dist/', reason: 'third-party stylesheet loaded lazily' },
]

// The package edges ("a -> b") a cycle may still use; a cycle made only of these is known,
// so a new cycle needs a new edge. Empty: no cycle is allowed; artboard reaches
// pptx-artboard, SVG and the image editor through host capabilities (Artboard
// capabilities) and holds the template rules it uses itself (Artboard layers)
// (docs/spec/architecture.md -> Dependency rules).
export const KNOWN_CYCLE_EDGES = []

/**
 * The layers of @gladoffice/artboard. `ui`: the editor's entry modules and stores (files of
 * the package); what reaches one of them is UI. `uiExports`: the package exports that are
 * UI. `lower`: the model and runtime exports (the renderer is Svelte and may use the DOM,
 * but never the editor's state); a folder pattern exports every module of that folder.
 * `consumers`: the workspaces that may use only the lower layer.
 */
export const ARTBOARD_LAYERS = {
  dir: 'packages/artboard',
  ui: [
    'src/Editor.svelte',
    'src/mount.ts',
    'src/index.ts',
    'src/island.ts',
    'src/store/editorStore.svelte.ts',
    'src/components/uiState.svelte.ts',
    'src/components/overlays.svelte.ts',
    'src/components/host.svelte.ts',
    'src/components/responsive/preview.svelte.ts',
    'src/components/video/state.svelte.ts',
  ],
  uiExports: [
    '.',
    './mount',
    './island',
    './gallery',
    './gallery/home',
    './style-picker',
    './styles.css',
  ],
  // modules in a lower folder that use the editor's state: UI, so no lower pattern exports them
  uiModules: [
    'src/agent/lazy.ts',
    'src/agent/surface.ts',
    'src/code/insert.ts',
    'src/media/linked.ts',
    'src/media/linkedAudio.ts',
    'src/media/linkedMusic.ts',
    'src/media/svgAssets.ts',
    'src/model3d/linked.ts',
    'src/sound/menu.svelte.ts',
    'src/video/ops.ts',
  ],
  lower: [
    './model',
    './types',
    './capabilities',
    './thumbnail',
    './translate/texts',
    './PageRenderer.svelte',
    './video-encoder',
    './export-fonts',
    './site/post-names',
    // the Keyboard shortcuts list for Help's keyboard pages (editors.md, Keyboard shortcuts button)
    './shortcut-list',
    // the Design editor's strings for another editor (svg-editor.md, Basic shapes)
    './strings-in',
    './template-search',
    './style-service',
    './style-previews',
    './motion-showcase',
    './pptx-saver',
    './pptx/embed-fonts',
    './stylepicker/types',
    './gallery/galleryUrl',
    './search/lexicon-shards.mjs',
    './search/stage-core.mjs',
    './search/staged-file.mjs',
    './animation/parallax-rate.mjs',
    './rig',
    './rig/library',
    './roles',
    './template-rules/model-sources',
    './export/html/semantic-headings',
    './agent/*',
    './animation/*',
    './chart/*',
    './code/*',
    './code/page-policy.mjs',
    './data/*',
    './export/*',
    './fly-through/*',
    './fonts/*',
    './keep/*',
    './layout/*',
    './media/*',
    './model3d/*',
    './photos/*',
    './restyle/*',
    './search/*',
    './sound/*',
    './talk/*',
    './utils/*',
    './video/*',
    './reset.css',
    './theme.css',
    './editor.css',
  ],
  consumers: [
    'packages/templates',
    'packages/pptx-artboard',
    'packages/stylepick',
    'packages/image-editor',
    'packages/cli',
    'apps/svg',
    'apps/styles-site',
  ],
}

/** Package imports a workspace never makes (`from` a folder prefix, `to` a package name). */
export const FORBIDDEN_IMPORTS = [
  {
    from: 'packages/cli/',
    to: '@gladoffice/web',
    reason: 'the CLI reuses packages, never the web app (a shared module goes into a package)',
  },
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
export function sourceFiles(root, dir) {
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

/**
 * Comments blanked out (newlines kept), strings and template literals left alone, so a
 * `/*` or `//` inside a string ('image/*', 'https://…') starts no comment. A quote string
 * ends at its line; a regular expression literal is not recognised, which is fine for
 * import statements.
 */
export function stripComments(text) {
  let out = ''
  let i = 0
  while (i < text.length) {
    const c = text[i]
    const next = text[i + 1]
    if (c === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2)
      const stop = end < 0 ? text.length : end + 2
      out += text.slice(i, stop).replace(/[^\n]/g, ' ')
      i = stop
    } else if (c === '/' && next === '/') {
      const end = text.indexOf('\n', i)
      const stop = end < 0 ? text.length : end
      out += ' '.repeat(stop - i)
      i = stop
    } else if (c === "'" || c === '"' || c === '`') {
      let j = i + 1
      while (j < text.length && text[j] !== c && (c === '`' || text[j] !== '\n')) {
        j += text[j] === '\\' ? 2 : 1
      }
      out += text.slice(i, j + 1)
      i = j + 1
    } else {
      out += c
      i++
    }
  }
  return out
}

const STRING = String.raw`(['"\x60])([^'"\x60\n]+)\1`
const PATTERNS = [
  new RegExp(String.raw`\b(?:import|export)\s[^;'"\x60]*?\bfrom\s*${STRING}`, 'g'),
  new RegExp(String.raw`\bimport\s*${STRING}`, 'g'),
  new RegExp(String.raw`\bimport\s*\(\s*${STRING}`, 'g'),
  new RegExp(String.raw`\brequire\s*\(\s*${STRING}`, 'g'),
  new RegExp(String.raw`@import\s+url\(\s*${STRING}`, 'g'),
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
    for (const m of code.matchAll(re)) {
      found.push({ index: m.index, spec: m[2], glob: false, type: isTypeOnly(m[0]) })
    }
  }
  for (const m of code.matchAll(GLOB)) {
    for (const s of m[1].matchAll(/(['"`])([^'"`\n]+)\1/g)) {
      found.push({
        index: m.index,
        spec: s[2].replace(/^!/, ''),
        glob: true,
        type: false,
        negated: s[2].startsWith('!'),
      })
    }
  }
  found.sort((a, b) => a.index - b.index)
  const line = (i) => code.slice(0, i).split('\n').length
  // `at` tells one import.meta.glob() call's patterns from another's
  return found.map(({ index, ...rest }) => ({ line: line(index), at: index, ...rest }))
}

/** `import type …`, `export type …` or an import whose every name is marked `type`. */
function isTypeOnly(statement) {
  if (/^(?:import|export)\s+type\b/.test(statement)) return true
  const names = /^import\s*\{([^}]*)\}\s*from/.exec(statement)
  if (!names) return false
  const items = names[1]
    .split(',')
    .map((n) => n.trim())
    .filter(Boolean)
  return items.length > 0 && items.every((n) => n.startsWith('type '))
}

/**
 * Source that ships, by its path inside the workspace: not tests or test helpers, not the
 * workspace's tools, scripts, dev harness or config folders, not build configs or other
 * files at the workspace root, not declaration files.
 */
export function isShippedSource(path) {
  return !(
    /(^|\/)(tests?|__tests__|e2e)\//.test(path) ||
    /^(dev|tools|scripts|bench|config)\//.test(path) ||
    /\.(test|spec)\.[a-z]+$/.test(path) ||
    /(^|\/)[^/]*\.config\.[a-z]+$/.test(path) ||
    /\.d\.ts$/.test(path) ||
    !path.includes('/')
  )
}

// a folder entry ('a/b/') also covers an import of the folder itself (its index)
const matches = (prefix, path) =>
  prefix === undefined ||
  path === prefix ||
  (prefix.endsWith('/') && (path.startsWith(prefix) || path === prefix.slice(0, -1)))

function allowed(file, target, glob, allow) {
  return allow.find(
    (a) =>
      matches(a.from, file) &&
      matches(a.target, target) &&
      (!a.glob || glob) &&
      (!a.test || isTestFile(file)),
  )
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
        const rule = allowed(file, hit.target, glob, allow)
        if (rule) exempt.push({ ...hit, reason: rule.reason })
        else violations.push(hit)
      }
    }
  }
  return { violations, exempt }
}

const DEP_FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']

/** Edges between workspace packages: from import statements and from package.json. */
const EXTENSIONS = ['', '.ts', '.tsx', '.mts', '.js', '.mjs', '.svelte', '/index.ts', '/index.js']

/** The file (repository-relative) a relative specifier names, or undefined. */
export function resolveFile(root, from, spec) {
  const base = toPosix(
    relative(root, resolve(dirname(join(root, from)), spec.replace(/[?#].*$/, ''))),
  )
  return EXTENSIONS.map((e) => base + e).find((f) => existsSync(join(root, f)) && SOURCE.test(f))
}

/** The file a package specifier (`name` or `name/sub`) reaches through the package's exports. */
export function resolveExport(ws, spec) {
  const sub = '.' + spec.slice(ws.name.length).replace(/[?#].*$/, '')
  const exp = typeof ws.json.exports === 'string' ? { '.': ws.json.exports } : ws.json.exports
  if (!exp) return `${ws.dir}/${sub.slice(2)}`
  for (const [key, value] of Object.entries(exp)) {
    const v = typeof value === 'string' ? value : (value?.default ?? value?.import)
    if (typeof v !== 'string') continue
    const [kp, ks = ''] = key.split('*')
    if (key === sub) return posix.join(ws.dir, v)
    if (key.includes('*') && sub.startsWith(kp) && sub.endsWith(ks)) {
      return posix.join(ws.dir, v.replace('*', sub.slice(kp.length, sub.length - ks.length)))
    }
  }
  return undefined
}

/**
 * Edges between workspace packages. `imports`: the value imports of shipped source, by
 * package name or by a relative path into another workspace. Shipped source is what
 * isShippedSource accepts, plus any file under scripts/ or tools/ that shipped code reaches
 * through a package export, and what that file imports in turn. `types` adds the type-only
 * imports; `manifests` holds the package.json dependencies.
 */
export function packageGraphs(root) {
  const workspaces = listWorkspaces(root)
  const byName = new Map(workspaces.map((w) => [w.name, w]))
  const owner = (path) => workspaces.find((w) => path.startsWith(`${w.dir}/`))
  const values = new Map(workspaces.map((w) => [w.name, new Set()]))
  const typeOnly = new Map(workspaces.map((w) => [w.name, new Set()]))
  // a queued file with the workspace it ships in: its owner, or, for a file no workspace
  // owns (a repository tool), the workspace whose shipped code reaches it
  const queue = workspaces.flatMap((ws) =>
    sourceFiles(root, ws.dir)
      .filter((f) => isShippedSource(f.slice(ws.dir.length + 1)))
      .map((file) => ({ file, ws })),
  )
  const key = (file, ws) => (owner(file) ? file : `${ws.name}\0${file}`)
  const seen = new Set(queue.map(({ file, ws }) => key(file, ws)))
  const reach = (file, from) => {
    if (!file || !existsSync(join(root, file))) return
    const ws = owner(file) ?? from
    if (seen.has(key(file, ws))) return
    seen.add(key(file, ws))
    queue.push({ file, ws })
  }
  while (queue.length) {
    const { file, ws } = queue.pop()
    // a file outside every workspace ships whole once shipped code reaches it
    const shippedAsSource = owner(file) === ws && isShippedSource(file.slice(ws.dir.length + 1))
    for (const { spec, type, glob } of specifiers(readFileSync(join(root, file), 'utf8'))) {
      if (glob) continue
      const m = /^(@[^/]+\/[^/?#]+|[^@./][^/?#]*)/.exec(spec)
      let target
      if (m && byName.has(m[1])) {
        target = byName.get(m[1])
        if (!type) reach(resolveExport(target, spec), ws)
      } else if (spec.startsWith('.')) {
        const path = resolveFile(root, file, spec)
        target = path ? owner(path) : undefined
        // follow relative imports only from files reached through an export
        if (!type && path && !shippedAsSource) reach(path, ws)
        // an allow-listed relative import into another workspace is an edge too
        if (target && target !== ws && !type) reach(path, ws)
      }
      if (target && target !== ws) (type ? typeOnly : values).get(ws.name).add(target.name)
    }
  }
  const imports = new Map()
  const types = new Map()
  const manifests = new Map()
  for (const ws of workspaces) {
    imports.set(ws.name, values.get(ws.name))
    // the value edges plus the type-only ones
    types.set(ws.name, new Set([...values.get(ws.name), ...typeOnly.get(ws.name)]))
    const fromManifest = new Set()
    for (const field of DEP_FIELDS) {
      for (const dep of Object.keys(ws.json[field] ?? {})) {
        if (byName.has(dep) && dep !== ws.name) fromManifest.add(dep)
      }
    }
    manifests.set(ws.name, fromManifest)
  }
  return { imports, types, manifests }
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

const isTestFile = (path) => /(^|\/)(tests?|__tests__|e2e)\/|\.(test|spec)\.[a-z]+$/.test(path)

/** The export key of `exports` that `sub` ('.' or './x/y') matches, or undefined. */
function exportKey(exportsField, sub) {
  if (!exportsField) return undefined
  if (sub in exportsField) return sub
  return Object.keys(exportsField)
    .filter((key) => {
      const [kp, ks = ''] = key.split('*')
      return (
        key.includes('*') && sub.startsWith(kp) && sub.endsWith(ks) && sub.length >= key.length - 1
      )
    })
    .sort((a, b) => b.indexOf('*') - a.indexOf('*') || b.length - a.length)[0]
}

/**
 * The first UI root the value imports of `start` reach inside the package, as a chain of
 * files from `start` to it, or undefined. Relative imports only, static and import().
 */
function uiChain(root, start, uiRoots, cache) {
  if (cache.has(start)) return cache.get(start)
  const parent = new Map([[start, null]])
  const queue = [start]
  let found
  while (queue.length && !found) {
    const file = queue.shift()
    if (uiRoots.has(file)) {
      found = file
      break
    }
    if (!/\.(ts|js|mjs|svelte)$/.test(file)) continue
    for (const { spec, type, glob } of specifiers(readFileSync(join(root, file), 'utf8'))) {
      if (type || glob || !spec.startsWith('.')) continue
      const next = resolveFile(root, file, spec)
      if (next && !parent.has(next) && next.startsWith(`${uiRoots.dir}/`)) {
        parent.set(next, file)
        queue.push(next)
      }
    }
  }
  let chain
  if (found) {
    chain = []
    for (let f = found; f; f = parent.get(f)) chain.unshift(f)
  }
  cache.set(start, chain)
  return chain
}

/** Findings of the layer rules: `problems` fail, `reported` (tests) only inform. */
export function checkLayers(
  root,
  { layers = ARTBOARD_LAYERS, forbidden = FORBIDDEN_IMPORTS } = {},
) {
  const problems = []
  const reported = []
  const workspaces = listWorkspaces(root)
  const ws = workspaces.find((w) => w.dir === layers.dir)
  const uiRoots = new Set(layers.ui.map((f) => `${layers.dir}/${f}`))
  uiRoots.dir = layers.dir
  for (const f of uiRoots) if (!existsSync(join(root, f))) problems.push(`${f}: UI root is missing`)
  const exp = typeof ws.json.exports === 'string' ? { '.': ws.json.exports } : ws.json.exports
  const lower = new Set(layers.lower)
  const ui = new Set(layers.uiExports)
  for (const key of Object.keys(exp)) {
    if (!lower.has(key) && !ui.has(key)) {
      problems.push(`${layers.dir}/package.json: export ${key} is in no layer (ARTBOARD_LAYERS)`)
    }
  }
  for (const key of lower) if (!(key in exp)) problems.push(`lower export ${key} is not exported`)
  const cache = new Map()
  const chainText = (chain) => chain.join(' -> ')
  // the editor's modules in a lower folder: not exported, and each must really be UI
  const uiModules = new Set((layers.uiModules ?? []).map((f) => `${layers.dir}/${f}`))
  for (const f of uiModules) {
    if (!existsSync(join(root, f))) problems.push(`${f}: UI module is missing`)
    else if (!uiChain(root, f, uiRoots, cache)) {
      problems.push(`${f} reaches no UI root: remove it from ARTBOARD_LAYERS.uiModules`)
    }
  }
  // each lower export that names one file, and every module behind a lower folder pattern
  for (const key of lower) {
    if (!(key in exp)) continue
    if (!key.includes('*')) {
      const file = posix.join(ws.dir, exp[key])
      const chain = uiChain(root, file, uiRoots, cache)
      if (chain) problems.push(`export ${key} reaches the UI: ${chainText(chain)}`)
      continue
    }
    const [prefix, suffix] = posix.join(ws.dir, exp[key]).split('*')
    const files = sourceFiles(root, prefix.replace(/\/$/, '')).filter(
      (f) =>
        f.startsWith(prefix) &&
        f.endsWith(suffix) &&
        !f.endsWith('.d.ts') &&
        !isTestFile(f.slice(ws.dir.length + 1)) &&
        !uiModules.has(f),
    )
    for (const file of files) {
      const chain = uiChain(root, file, uiRoots, cache)
      if (chain) problems.push(`${file} (export ${key}) reaches the UI: ${chainText(chain)}`)
    }
  }
  for (const dir of layers.consumers) {
    for (const file of sourceFiles(root, dir)) {
      const test = isTestFile(file.slice(dir.length + 1))
      const text = readFileSync(join(root, file), 'utf8')
      for (const { line, spec, type, glob } of specifiers(text)) {
        if (glob) continue
        const at = `${file}:${line}`
        let target
        if (spec === ws.name || spec.startsWith(`${ws.name}/`)) {
          const sub = '.' + spec.slice(ws.name.length).replace(/[?#].*$/, '')
          const key = exportKey(exp, sub)
          if (!key || !lower.has(key) || uiModules.has(resolveExport(ws, spec))) {
            const hit = `${at}: ${spec} is not a lower export of ${ws.name}`
            ;(test ? reported : problems).push(hit)
            continue
          }
          target = resolveExport(ws, spec)
        } else if (spec.startsWith('.')) {
          target = resolveFile(root, file, spec)
          if (!target?.startsWith(`${layers.dir}/`)) continue
        } else continue
        if (type || !target) continue
        const chain = uiChain(root, target, uiRoots, cache)
        if (chain) {
          const hit = `${at}: ${spec} reaches the UI: ${chainText(chain)}`
          ;(test ? reported : problems).push(hit)
        }
      }
    }
  }
  for (const rule of forbidden) {
    for (const w of workspaces) {
      if (!`${w.dir}/`.startsWith(rule.from) && !rule.from.startsWith(`${w.dir}/`)) continue
      for (const file of sourceFiles(root, w.dir)) {
        if (!file.startsWith(rule.from)) continue
        const target = workspaces.find((t) => t.name === rule.to)
        for (const { line, spec } of specifiers(readFileSync(join(root, file), 'utf8'))) {
          const named = spec === rule.to || spec.startsWith(`${rule.to}/`)
          const relative =
            spec.startsWith('.') &&
            target &&
            toPosix(relative_(root, resolve(dirname(join(root, file)), spec))).startsWith(
              `${target.dir}/`,
            )
          if (named || relative) problems.push(`${file}:${line}: ${spec} (${rule.reason})`)
        }
      }
    }
  }
  return { problems, reported }
}

function main(argv) {
  const root =
    process.env.GLADOFFICE_CHECK_ROOT ?? resolve(dirname(fileURLToPath(import.meta.url)), '..')
  if (argv.includes('--layers')) {
    const { problems, reported } = checkLayers(root)
    for (const r of reported) console.log(`test helper: ${r}`)
    if (problems.length) {
      for (const p of problems) console.error(p)
      console.error(
        `check:layers: ${problems.length} import(s) break the layers (docs/spec/architecture.md -> Artboard layers).`,
      )
      process.exit(1)
    }
    console.log(
      `check:layers: the artboard's lower exports reach no UI root; its consumers use only them (${reported.length} test import(s) reported).`,
    )
    return
  }
  if (argv.includes('--cycles')) {
    const { imports, types, manifests } = packageGraphs(root)
    const known = new Set(KNOWN_CYCLE_EDGES)
    const newEdges = new Set()
    const cycles = findCycles(imports)
    console.log(`Package cycles in shipped source: ${cycles.length}`)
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
    for (const [flag, label, graph] of [
      ['--types', 'with type-only imports too', types],
      ['--manifest', 'in package.json dependencies', manifests],
    ]) {
      if (!argv.includes(flag)) continue
      const shipped = new Set(cycles)
      const more = findCycles(graph).filter((c) => !shipped.has(c))
      console.log(`Further package cycles ${label} (informative): ${more.length}`)
      for (const c of more) console.log(`  ${c}`)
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
