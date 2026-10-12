// SPDX-License-Identifier: Apache-2.0
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { createHash } from 'node:crypto'
import { builtinModules, createRequire } from 'node:module'
import {
  readdirSync,
  readFileSync,
  existsSync,
  mkdirSync,
  writeFileSync,
  cpSync,
  rmSync,
} from 'node:fs'
import { resolve, dirname, relative, isAbsolute } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { brotliCompressSync, gzipSync, constants } from 'node:zlib'
import { defineConfig, type Plugin, type Alias } from 'vite'
import type { OutputBundle, OutputChunk } from 'rollup'
import { findSourceChunk, hasLazyProvenance } from './config/chunk-graph'
import { precomputedCjkRegex } from './config/cjk-regex'
import { headersForPath, parseStaticHeaders } from './config/static-headers'
import { allowTemplateImages, templateSiteBase, writeTemplateSite } from './config/template-site'
// The PDF editor brings its own React Compiler, Tailwind and engine resolution.
import { gladofficePdf, pdfResolve } from '../pdf/vite.gladoffice'

const require = createRequire(import.meta.url)
const browserBuffer = require.resolve('buffer/')
const appRoot = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(appRoot, '../..')
const outDir = resolve(repoRoot, 'dist')
// The template site, built beside dist (docs/spec/architecture.md, Templates).
const templateSiteDir = resolve(repoRoot, 'dist-tmpl')
const templatesUrl = process.env.GLADOFFICE_TEMPLATES_URL
  ? templateSiteBase(process.env.GLADOFFICE_TEMPLATES_URL)
  : undefined
// Islands load from apps/<kind>/src/web/index.ts; page editors from their package entry.
const editorSources: Record<string, string> = {
  docs: '/apps/docs/src/web/index.ts',
  sheets: '/apps/sheets/src/web/index.ts',
  slides: '/packages/artboard/src/island.ts',
  pdf: '/apps/pdf/src/web/index.ts',
  design: '/packages/artboard/src/island.ts',
  code: '/apps/code/src/index.ts',
}
const workerModuleGraph: Record<string, string[]> = {}
const builtins = new Set(builtinModules.flatMap((name) => [name, `node:${name}`]))
const forbidden =
  /(?:^|[/\\])(?:ee|electron|electron-updater|electron-vite)(?:[/\\]|$)|\/src\/(?:main|preload)\//

// Resolve every workspace export against this checkout rather than following a
// shared node_modules symlink into another worktree. Preserve browser conditions.
function workspaceAliases(): Alias[] {
  const aliases: Alias[] = []
  const packages = resolve(repoRoot, 'packages')
  for (const directory of readdirSync(packages)) {
    const manifest = resolve(packages, directory, 'package.json')
    if (!existsSync(manifest)) continue
    const pkg = JSON.parse(readFileSync(manifest, 'utf8')) as {
      name: string
      exports?: Record<string, unknown> | string
    }
    const select = (entry: unknown): string | undefined => {
      if (typeof entry === 'string') return entry
      if (!entry || typeof entry !== 'object') return undefined
      const conditions = entry as Record<string, unknown>
      return select(conditions.browser) ?? select(conditions.import) ?? select(conditions.default)
    }
    const entries =
      typeof pkg.exports === 'string'
        ? { '.': pkg.exports }
        : (pkg.exports ?? { '.': './src/index.ts' })
    for (const [subpath, entry] of Object.entries(entries)) {
      const destination = select(entry)
      if (!destination) continue
      const source = `${pkg.name}${subpath === '.' ? '' : subpath.slice(1)}`
      if (source.includes('*')) {
        const escaped = source
          .split('*')
          .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
          .join('(.*)')
        aliases.push({
          find: new RegExp(`^${escaped}$`),
          replacement: resolve(packages, directory, destination).replace('*', '$1'),
        })
      } else aliases.push({ find: source, replacement: resolve(packages, directory, destination) })
    }
  }
  // Specific exports precede package roots (Vite string aliases match subpaths).
  const sorted = aliases.sort((a, b) => String(b.find).length - String(a.find).length)
  return sorted
}

function webBoundary(): Plugin {
  let serving = false
  return {
    name: 'gladoffice-browser-boundary',
    enforce: 'pre',
    configResolved(config) {
      serving = config.command === 'serve'
    },
    resolveId(source, importer) {
      // The explicit npm buffer implementation is browser JavaScript, not the
      // Node built-in. Keep node:buffer forbidden to prevent accidental fallback.
      // The dev server instead pre-bundles the bare import (optimizeDeps below):
      // an absolute path skips that step and serves CommonJS without exports.
      if (source === 'buffer') return serving ? null : browserBuffer
      if (
        builtins.has(source) ||
        source === 'electron' ||
        source.startsWith('electron/') ||
        source === 'electron-updater'
      ) {
        this.error(
          `Browser graph cannot import ${source}${importer ? ` from ${relative(repoRoot, importer)}` : ''}. Provide a real browser adapter.`,
        )
      }
      return null
    },
    moduleParsed(info) {
      if (
        forbidden.test(info.id.replaceAll('\\', '/')) ||
        info.id.includes('__vite-browser-external')
      ) {
        this.error(`Forbidden desktop module in browser graph: ${info.id}`)
      }
    },
  }
}

function moduleProvenance(id: string): string {
  const source = id.split('\0').join('')
  if (isAbsolute(source)) return relative(repoRoot, source)
  return id.includes('\0') ? `virtual:${source}` : relative(repoRoot, source)
}

function captureWorkerGraph(): Plugin {
  return {
    name: 'gladoffice-worker-provenance',
    generateBundle(_options, bundle) {
      for (const entry of Object.values(bundle)) {
        if (entry.type === 'chunk')
          workerModuleGraph[`worker:${entry.fileName}`] = Object.keys(entry.modules).map(
            moduleProvenance,
          )
      }
    },
  }
}

function chunksFor(bundle: OutputBundle, file: string, result = new Set<string>()): Set<string> {
  if (result.has(file)) return result
  result.add(file)
  const chunk = bundle[file]
  if (!chunk || chunk.type !== 'chunk') return result
  for (const imported of chunk.imports) chunksFor(bundle, imported, result)
  const metadata = (
    chunk as OutputChunk & {
      viteMetadata?: { importedCss: Set<string>; importedAssets: Set<string> }
    }
  ).viteMetadata
  for (const css of metadata?.importedCss ?? []) result.add(css)
  for (const asset of metadata?.importedAssets ?? []) result.add(asset)
  return result
}

function walk(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(resolve(directory, entry.name)) : [resolve(directory, entry.name)],
  )
}

// The dev server shares its origin with `bun run preview`. A production worker
// left there keeps answering navigations from its cache, so the dev page never
// loads. Serve a worker that clears GladOffice caches, unregisters itself and
// reloads its pages; the browser installs it on its next update check.
const retiringServiceWorker = `// SPDX-License-Identifier: Apache-2.0
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil((async () => {
  const names = await caches.keys();
  await Promise.all(names.filter(name => name.startsWith('gladoffice-')).map(name => caches.delete(name)));
  await self.registration.unregister();
  for (const client of await self.clients.matchAll({ type: 'window' })) client.navigate(client.url);
})()));
`

function retireServiceWorkerInDev(): Plugin {
  return {
    name: 'gladoffice-retire-service-worker-in-dev',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (new URL(request.url ?? '/', 'http://localhost').pathname !== '/sw.js') return next()
        response.setHeader('Content-Type', 'text/javascript; charset=utf-8')
        response.setHeader('Cache-Control', 'no-cache')
        response.end(retiringServiceWorker)
      })
    },
  }
}

function productionPreviewHeaders(): Plugin {
  return {
    name: 'gladoffice-production-preview-headers',
    configurePreviewServer(server) {
      const path = resolve(outDir, '_headers')
      if (!existsSync(path))
        throw new Error('Build the static distribution before previewing its security headers.')
      const rules = parseStaticHeaders(readFileSync(path, 'utf8'))
      server.middlewares.use((request, response, next) => {
        const pathname = new URL(request.url ?? '/', 'http://localhost').pathname
        for (const [name, value] of Object.entries(headersForPath(rules, pathname)))
          response.setHeader(name, value)
        next()
      })
    },
  }
}

function staticOutput(): Plugin {
  let initialAssets: string[] = []
  let runtimeAssets: string[] = []
  let moduleGraph: Record<string, string[]> = {}
  let editorAssets: Record<string, string[]> = {}
  let firstOpenAssets: Record<string, string[]> = {}
  let bundleWritten = false
  return {
    name: 'gladoffice-static-output',
    // Run after Vite's own generateBundle cleanup: vite:css-post deletes the
    // JS shells of CSS-only chunks there, and naming one of those here would
    // put a missing file in the preload manifest and the shell precache.
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const chunks = Object.values(bundle).filter(
          (entry): entry is OutputChunk => entry.type === 'chunk',
        )
        const shell = chunks.find((chunk) => chunk.facadeModuleId?.endsWith('/index.html'))
        if (!shell) this.error('The initial shell entry is missing.')
        initialAssets = [...chunksFor(bundle, shell.fileName)]
        const runtime = chunks.find((chunk) => chunk.facadeModuleId?.endsWith('/editor.html'))
        if (!runtime) this.error('The isolated editor bootstrap entry is missing.')
        runtimeAssets = [...chunksFor(bundle, runtime.fileName)]
        moduleGraph = {
          ...workerModuleGraph,
          ...Object.fromEntries(
            chunks.map((chunk) => [
              chunk.fileName,
              Object.keys(chunk.modules).map(moduleProvenance),
            ]),
          ),
        }
        editorAssets = Object.fromEntries(
          Object.entries(editorSources).map(([kind, source]) => {
            const chunk = findSourceChunk(chunks, source)
            if (!chunk) this.error(`Missing editor source in emitted graph: ${kind}`)
            if (!hasLazyProvenance(chunks, chunk.fileName))
              this.error(`Editor ${kind} has no dynamic-import provenance.`)
            if (initialAssets.includes(chunk.fileName))
              this.error(`Editor ${kind} entered the initial shell dependency graph.`)
            // Fonts remain demand-loaded, including CJK unicode-range subsets.
            return [
              kind,
              [...chunksFor(bundle, chunk.fileName)].filter((file) =>
                /\.(?:js|css|wasm)$/.test(file),
              ),
            ]
          }),
        )
        // What opening an editor downloads before its own import() calls: the budget
        // in quality.md is measured on this list, the prefetch list grows below.
        firstOpenAssets = Object.fromEntries(
          Object.entries(editorAssets).map(([kind, files]) => [kind, [...files]]),
        )
        // Sheets imports its dialogs, panels, other languages' dictionaries, the
        // metafile converter and the gateway's CSV, blank-workbook and save code on
        // first use; a first offline use (a new sheet too) still needs them.
        const sheetsLazy =
          /\/apps\/sheets\/src\/|\/packages\/xlsx-gateway\/src\/|\/packages\/docx-engine\/src\/metafile\.ts$/
        const pending = [...editorAssets.sheets!]
        while (pending.length) {
          const chunk = bundle[pending.pop()!]
          if (chunk?.type !== 'chunk') continue
          for (const lazy of chunk.dynamicImports) {
            const target = bundle[lazy]
            if (target?.type !== 'chunk') continue
            if (
              !Object.keys(target.modules).some((id) => sheetsLazy.test(id.replaceAll('\\', '/')))
            )
              continue
            for (const file of chunksFor(bundle, lazy))
              if (/\.(?:js|css)$/.test(file) && !editorAssets.sheets!.includes(file)) {
                editorAssets.sheets!.push(file)
                pending.push(file)
              }
          }
        }
        // The design island reaches its editor and template index through import(),
        // so the shell never parses them; a first offline open still needs both.
        const island = findSourceChunk(chunks, editorSources.design!)
        for (const lazy of island?.dynamicImports ?? [])
          for (const file of chunksFor(bundle, lazy))
            if (/\.(?:js|css)$/.test(file) && !editorAssets.design!.includes(file))
              editorAssets.design!.push(file)
        // Slides is the design island on a deck: a first offline open needs the same files.
        for (const file of editorAssets.design!)
          if (!editorAssets.slides!.includes(file)) editorAssets.slides!.push(file)
        // Vite worker binaries are emitted assets and may not appear in the
        // parent chunk's importedAssets metadata. Include the known engine binary
        // explicitly so precompile remains after-paint and off the main thread.
        for (const file of Object.keys(bundle)) {
          if (/gladoffice_xlsx_wasm_bg[^/]*\.wasm$/.test(file)) {
            editorAssets.sheets!.push(file)
            firstOpenAssets.sheets!.push(file)
          }
        }
        // Worker scripts are emitted assets too, reached only through
        // new URL('<name>.js', import.meta.url) in chunk code. Without them a
        // prefetched editor still cannot start its engine for a first offline open.
        const workerScripts = Object.values(bundle)
          .filter((entry) => entry.type === 'asset' && /\.m?js$/.test(entry.fileName))
          .map((entry) => entry.fileName)
        for (const files of [...Object.values(editorAssets), ...Object.values(firstOpenAssets)]) {
          for (const file of [...files]) {
            const entry = bundle[file]
            if (entry?.type !== 'chunk') continue
            for (const worker of workerScripts)
              if (!files.includes(worker) && entry.code.includes(`"${worker.split('/').pop()}"`))
                files.push(worker)
          }
        }
        this.emitFile({
          type: 'asset',
          fileName: 'editor-preload.json',
          source: JSON.stringify({
            license: 'SPDX-License-Identifier: Apache-2.0',
            editors: editorAssets,
          }),
        })
      },
    },
    writeBundle() {
      bundleWritten = true
    },
    async closeBundle() {
      if (!bundleWritten || !initialAssets.length) return
      if (templatesUrl) {
        const headers = resolve(outDir, '_headers')
        writeFileSync(headers, allowTemplateImages(readFileSync(headers, 'utf8'), templatesUrl))
        const count = writeTemplateSite(resolve(repoRoot, 'packages/templates'), templateSiteDir)
        console.log(`\nTemplate site for ${templatesUrl}: ${count} files in ${templateSiteDir}`)
      }
      const pdfRoot = resolve(repoRoot, 'node_modules/pdfjs-dist')
      if (existsSync(resolve(pdfRoot, 'package.json'))) {
        const version = JSON.parse(readFileSync(resolve(pdfRoot, 'package.json'), 'utf8')).version
        for (const directory of ['cmaps', 'standard_fonts', 'wasm']) {
          const source = resolve(pdfRoot, directory)
          if (existsSync(source)) {
            const destination = resolve(outDir, 'pdfjs', version, directory)
            mkdirSync(dirname(destination), { recursive: true })
            cpSync(source, destination, {
              recursive: true,
              filter: (path) => !/(?:^|[/\\])quickjs-eval\.(?:wasm|js)$/.test(path),
            })
          }
        }
      }
      const licenses = resolve(outDir, 'licenses')
      mkdirSync(licenses, { recursive: true })
      for (const filename of [
        'LICENSE',
        'LICENSE-APACHE',
        'LICENSE-APACHE',
        'NOTICE',
        'LICENSE-UNICODE.txt',
        'ASSET-MODIFICATIONS.md',
      ]) {
        const source = resolve(repoRoot, filename)
        if (existsSync(source)) cpSync(source, resolve(licenses, filename))
      }
      for (const directory of [
        'apps/docs/src/renderer/fonts',
        'packages/ui/src/fonts',
        'packages/docx-engine/src/vendor',
        'packages/pptx-engine/src/vendor',
        'apps/web/src/vendor',
      ]) {
        const sourceRoot = resolve(repoRoot, directory)
        if (!existsSync(sourceRoot)) continue
        for (const file of walk(sourceRoot).filter((path) =>
          /[/\\](?:LICENSE|NOTICE|OFL|COPYING)(?:[.-]|$)/i.test(path),
        )) {
          const destination = resolve(licenses, relative(repoRoot, file))
          mkdirSync(dirname(destination), { recursive: true })
          cpSync(file, destination)
        }
      }
      // The web distribution has a different dependency graph from desktop.
      // Generate mandatory notices from exactly these main and worker modules,
      // copied codecs/fonts, and the compiled WASM crate graph.
      const { generateWebNotices } = (await import(
        pathToFileURL(resolve(repoRoot, 'tools/gen-web-notices.mjs')).href
      )) as {
        generateWebNotices(options: {
          root: string
          graph: { modules: Record<string, string[]> }
          output: string
          dist: string
        }): unknown
      }
      const noticeGraphPath = resolve(outDir, '.gladoffice-notice-graph.json')
      writeFileSync(
        noticeGraphPath,
        JSON.stringify({ license: 'SPDX-License-Identifier: Apache-2.0', modules: moduleGraph }),
      )
      generateWebNotices({
        root: repoRoot,
        graph: { modules: moduleGraph },
        output: resolve(licenses, 'THIRD-PARTY-NOTICES.txt'),
        dist: outDir,
      })
      rmSync(noticeGraphPath)
      const files = walk(outDir).filter(
        (file) =>
          !file.endsWith('.br') &&
          !file.endsWith('.gz') &&
          !file.endsWith('/sw.js') &&
          !file.endsWith('/gladoffice-build.json'),
      )
      const version = createHash('sha256')
      for (const file of files.sort())
        version.update(relative(outDir, file)).update(readFileSync(file))
      const hash = version.digest('hex').slice(0, 16)
      const shellFiles = [
        ...new Set([
          'index.html',
          'editor.html',
          'favicon.svg',
          'manifest.webmanifest',
          'icon-192.png',
          'editor-preload.json',
          ...initialAssets,
          // Fetching editor.html alone does not fetch its module script. Cache
          // the lightweight bootstrap too so prefetched editors can start offline.
          ...runtimeAssets,
        ]),
      ]
      const allAssets = files
        .map((file) => relative(outDir, file).replaceAll('\\', '/'))
        .filter((file) => !file.startsWith('.') && !file.endsWith('.map'))
      writeFileSync(
        resolve(outDir, 'sw.js'),
        serviceWorkerSource(hash, shellFiles, allAssets, templatesUrl),
      )
      const sizes = files
        .filter((file) => /\.(?:js|css|wasm|html|json|svg)$/.test(file))
        .map((file) => {
          const bytes = readFileSync(file)
          const brotli = brotliCompressSync(bytes, {
            params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
          })
          // Measured only: Cloudflare Pages compresses responses itself, and
          // compressed copies would double the deployed file count.
          const gzip = gzipSync(bytes, { level: 9 })
          return {
            file: relative(outDir, file),
            raw: bytes.length,
            gzip: gzip.length,
            brotli: brotli.length,
          }
        })
      const initialJavaScript = sizes.filter(
        (entry) => initialAssets.includes(entry.file) && entry.file.endsWith('.js'),
      )
      const report = {
        license: 'SPDX-License-Identifier: Apache-2.0',
        version: hash,
        templateSite: templatesUrl ?? null,
        initialJavaScript,
        initialJavaScriptBrotli: initialJavaScript.reduce(
          (total, entry) => total + entry.brotli,
          0,
        ),
        editors: editorAssets,
        firstOpen: firstOpenAssets,
        sizes,
        modules: moduleGraph,
      }
      writeFileSync(resolve(outDir, 'gladoffice-build.json'), JSON.stringify(report, null, 2))
      if (report.initialJavaScriptBrotli > 150 * 1024)
        throw new Error(
          `Initial JavaScript exceeds 150 KB Brotli: ${report.initialJavaScriptBrotli} bytes`,
        )
      console.log(
        `\nGladOffice shell: ${(report.initialJavaScriptBrotli / 1024).toFixed(1)} KB Brotli JS. Static output: ${outDir}`,
      )
      // The office-format converter (tools/lo-wasm/package.mjs output), when given: copied
      // last, so it is not precached for offline use, not hashed into the build version
      // and not measured (hundreds of MB, loaded only when a legacy file is opened).
      const convert = process.env.GLADOFFICE_CONVERT_DIR
      if (convert) {
        if (!existsSync(resolve(convert, 'manifest.json')))
          throw new Error(`GLADOFFICE_CONVERT_DIR has no manifest.json: ${convert}`)
        cpSync(convert, resolve(outDir, 'convert'), {
          recursive: true,
          filter: (path) => !/[/\\]\.[^/\\]+$/.test(path),
        })
      }
    },
  }
}

function serviceWorkerSource(
  version: string,
  shellFiles: string[],
  assets: string[],
  templates = '',
): string {
  return `// SPDX-License-Identifier: Apache-2.0
// Generated from the exact build graph. No user documents, API requests, tokens,
// or URLs with query parameters are ever cached; the only cross-origin responses
// cached are the public template site's (docs/spec/architecture.md, Templates).
const VERSION = ${JSON.stringify(version)};
const SHELL_CACHE = 'gladoffice-shell-' + VERSION;
const ASSET_CACHE = 'gladoffice-assets-' + VERSION;
// Not versioned: templates opened once stay available offline across releases.
const TEMPLATE_CACHE = 'gladoffice-templates';
const TEMPLATES = ${JSON.stringify(templates)};
const SCOPE = new URL(self.registration.scope);
const SHELL = ${JSON.stringify(shellFiles)}.map(path => new URL(path, SCOPE).href);
const ALLOWED = new Set(${JSON.stringify(assets)}.map(path => new URL(path, SCOPE).href));
let warned = false;
async function warnCacheUnavailable() {
  if (warned) return;
  warned = true;
  try {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of clients) client.postMessage({ type: 'OFFLINE_CACHE_UNAVAILABLE' });
  } catch { /* Reporting cannot break an otherwise usable online editor. */ }
}
// Stale-while-revalidate: a cached template answers at once (offline too) and the
// network refreshes it. Only successful CORS responses are kept, never opaque ones.
// A fresh request by URL carries none of the page's headers, so it never needs a
// CORS preflight, which a static host does not answer.
function fromTemplateSite(event) {
  const request = event.request.url;
  const cache = caches.open(TEMPLATE_CACHE).catch(() => { void warnCacheUnavailable(); });
  let stored = Promise.resolve();
  const network = fetch(request, { mode: 'cors', credentials: 'omit' }).then(response => {
    if (response.ok && response.type === 'cors') {
      const copy = response.clone();
      stored = cache.then(open => open && open.put(request, copy)).catch(() => warnCacheUnavailable());
    }
    return response;
  });
  event.waitUntil(network.then(() => stored, () => {}));
  event.respondWith(cache.then(open => open && open.match(request)).catch(() => undefined).then(cached => cached || network));
}
self.addEventListener('install', event => event.waitUntil(caches.open(SHELL_CACHE).then(cache => cache.addAll(SHELL)).catch(async error => { await warnCacheUnavailable(); throw error; })));
self.addEventListener('activate', event => event.waitUntil((async () => {
  await self.clients.claim();
  // Keep one prior release for other open suite windows that still reference
  // its hashed lazy chunks. No user document data lives in these caches.
  const names = await caches.keys();
  const versions = [...new Set(names.filter(name => /^gladoffice-(?:shell|assets)-/.test(name)).map(name => name.replace(/^gladoffice-(?:shell|assets)-/, '')))];
  const previous = versions.filter(version => version !== VERSION).at(-1);
  await Promise.all(names.filter(name => /^gladoffice-(?:shell|assets)-/.test(name) && !name.endsWith(VERSION) && (!previous || !name.endsWith(previous))).map(name => caches.delete(name)));
})()));
self.addEventListener('message', event => {
  if (event.data?.type === 'APPLY_UPDATE') self.skipWaiting();
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  // Request URLs keep the fragment, so a reload of the hash-routed shell
  // (e.g. /#/home) must still match the scope and cached asset URLs.
  url.hash = '';
  if (TEMPLATES && request.method === 'GET' && !url.search && url.href.startsWith(TEMPLATES)) {
    fromTemplateSite(event);
    return;
  }
  if (request.method !== 'GET' || url.origin !== SCOPE.origin || url.search || request.headers.has('authorization') || request.headers.has('x-api-key')) return;
  if (request.mode === 'navigate' && (url.href === SCOPE.href || url.pathname.endsWith('/index.html') || url.pathname.endsWith('/editor.html'))) {
    // Serve the shell version installed with this worker immediately. Mixing a
    // fresh network HTML file with an older asset allowlist breaks offline use.
    // Browser worker-update checks still discover and offer each new release.
    event.respondWith((async () => {
      try {
        const cache = await caches.open(SHELL_CACHE);
        const page = new URL(url.pathname.endsWith('/editor.html') ? 'editor.html' : 'index.html', SCOPE).href;
        const cached = await cache.match(page);
        if (cached) return cached;
      } catch { await warnCacheUnavailable(); }
      return fetch(request);
    })());
    return;
  }
  if (!ALLOWED.has(url.href)) return;
  event.respondWith((async () => {
    let assets;
    try {
      const shell = await caches.open(SHELL_CACHE);
      assets = await caches.open(ASSET_CACHE);
      const cached = await shell.match(request) || await assets.match(request);
      if (cached) return cached;
    } catch { await warnCacheUnavailable(); }
    const response = await fetch(request);
    if (response.ok && response.type === 'basic' && assets) {
      try { await assets.put(request, response.clone()); }
      catch { await warnCacheUnavailable(); }
    }
    return response;
  })());
});
`
}

export default defineConfig({
  root: appRoot,
  base: './',
  publicDir: resolve(appRoot, 'public'),
  plugins: [
    svelte(),
    ...gladofficePdf(),
    webBoundary(),
    precomputedCjkRegex(),
    staticOutput(),
    productionPreviewHeaders(),
    retireServiceWorkerInDev(),
  ],
  resolve: {
    alias: workspaceAliases(),
    conditions: ['browser', 'module', 'import', 'default', 'development|production'],
  },
  define: {
    'import.meta.env.GLADOFFICE_TEMPLATES_URL': JSON.stringify(templatesUrl ?? ''),
  },
  esbuild: { jsx: 'automatic' },
  optimizeDeps: { include: ['buffer'] },
  worker: { format: 'es', plugins: () => [pdfResolve(), webBoundary(), captureWorkerGraph()] },
  build: {
    outDir,
    emptyOutDir: true,
    target: ['es2022', 'chrome120', 'firefox120', 'safari17'],
    assetsInlineLimit: 0,
    sourcemap: false,
    manifest: true,
    rollupOptions: {
      input: { home: resolve(appRoot, 'index.html'), editor: resolve(appRoot, 'editor.html') },
    },
  },
  server: { host: '127.0.0.1', port: 4173, strictPort: true, fs: { allow: [repoRoot] } },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
})
