// SPDX-License-Identifier: Apache-2.0
// Bundles src/design-page.ts, the page script of the CLI's design and slide renderer, for
// the browser: the artboard canvas's PageRenderer (Svelte, compiled here) and its
// stylesheet in one classic script. build.mjs writes it to dist/design-page.js; a checkout
// running the sources builds it in memory on first use (src/resources.ts).
import { build, transform } from 'esbuild'
import { readFileSync } from 'node:fs'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compile, compileModule } from 'svelte/compiler'

const here = dirname(fileURLToPath(import.meta.url))

/**
 * A component compiled with its styles injected. Svelte injects the scoped CSS with its
 * comments and line breaks (about 30 KB over the office pages), so the scoped sheet is
 * minified and put in its place.
 */
async function compileInjected(path) {
  const source = readFileSync(path, 'utf8')
  const options = { filename: path, generate: 'client' }
  const { code } = compile(source, { ...options, css: 'injected' }).js
  const css = compile(source, { ...options, css: 'external' }).css?.code
  const start = code.indexOf('\n\tcode: ', code.indexOf('const $$css = {'))
  const end = code.indexOf("'\n};", start)
  if (!css || start < 0 || end < 0) return code
  const minified = (await transform(css, { loader: 'css', minify: true })).code.trim()
  return `${code.slice(0, start)}\n\tcode: ${JSON.stringify(minified)}${code.slice(end + 1)}`
}

/** Svelte components and rune modules, compiled for the browser with their styles injected. */
export const svelte = {
  name: 'svelte',
  setup(b) {
    b.onLoad({ filter: /\.svelte$/ }, async (args) => ({
      contents: await compileInjected(args.path),
      loader: 'js',
      resolveDir: dirname(args.path),
    }))
    b.onLoad({ filter: /\.svelte\.(ts|js)$/ }, async (args) => {
      const { code } = await transform(readFileSync(args.path, 'utf8'), { loader: 'ts' })
      return {
        contents: compileModule(code, { filename: args.path, generate: 'client' }).js.code,
        loader: 'js',
        resolveDir: dirname(args.path),
      }
    })
  },
}

/** Vite's `?raw` imports: the file's text (a package's file through its exports). */
export const rawText = {
  name: 'raw-text',
  setup(b) {
    b.onResolve({ filter: /\?raw$/ }, async (args) => {
      const spec = args.path.replace(/\?raw$/, '')
      if (spec.startsWith('.')) return { path: join(args.resolveDir, spec), namespace: 'raw-text' }
      const found = await b.resolve(spec, { kind: args.kind, resolveDir: args.resolveDir })
      return found.errors.length
        ? { errors: found.errors }
        : { path: found.path, namespace: 'raw-text' }
    })
    b.onLoad({ filter: /.*/, namespace: 'raw-text' }, (args) => ({
      contents: readFileSync(args.path, 'utf8'),
      loader: 'text',
    }))
  },
}

/**
 * The 3D space fly-through's body maps (`fly-through/space/bodies/*.webp?url`), inlined as data URLs: the
 * page has no app origin to fetch them from, and a video or picture of a 3D space must show
 * the planets with their maps (docs/spec/fly-through.md, 9.5). Other pictures stay empty.
 */
export const pageAssets = {
  name: 'page-assets',
  setup(b) {
    b.onResolve({ filter: /\.webp\?url$/ }, (args) =>
      /[\\/]fly-through[\\/]space[\\/]bodies$/.test(args.resolveDir)
        ? { path: join(args.resolveDir, args.path.replace(/\?url$/, '')), namespace: 'body-maps' }
        : undefined,
    )
    b.onLoad({ filter: /.*/, namespace: 'body-maps' }, (args) => ({
      contents: `export default ${JSON.stringify(
        `data:image/webp;base64,${readFileSync(args.path).toString('base64')}`,
      )}`,
      loader: 'js',
    }))
    b.onResolve({ filter: /^@gladoffice\/ui\/fonts\/.*\.(ttf|woff2)\?url$/ }, ({ path }) => ({
      path: basename(path, '?url'),
      namespace: 'office-font',
    }))
    b.onLoad({ filter: /.*/, namespace: 'office-font' }, ({ path }) => ({
      contents: '/asset/' + path,
      loader: 'text',
    }))
  },
}

/**
 * The Word export's converter (pdf2docx) in the page: its deflate and its system font
 * metrics become the browser stand-ins the app's build gives it (apps/pdf/vite.gladoffice.ts,
 * `pdfResolve`). Before `noNode`, which would take `node:zlib`.
 */
const pdf2docxInBrowser = {
  name: 'pdf2docx-in-browser',
  setup(b) {
    b.onResolve({ filter: /^node:zlib$|[\\/]font-metrics[\\/]src[\\/]index$/ }, (args) =>
      /[\\/]pdf2docx[\\/]src[\\/]/.test(args.importer)
        ? b.resolve(
            `@gladoffice/pdf/convert-browser/${args.path === 'node:zlib' ? 'zlib' : 'font-metrics'}`,
            { kind: args.kind, resolveDir: here },
          )
        : undefined,
    )
  },
}

/**
 * Node built-ins some shared modules name for their Node paths: never reached in the page. An
 * empty CommonJS module, so a named import (the Word export's font metrics read `node:fs`'s
 * `openSync`) bundles as an absent property.
 */
export const noNode = {
  name: 'no-node',
  setup(b) {
    b.onResolve({ filter: /^node:/ }, (args) => ({ path: args.path, namespace: 'no-node' }))
    b.onLoad({ filter: /.*/, namespace: 'no-node' }, () => ({
      contents: 'module.exports = {}',
      loader: 'js',
    }))
  },
}

/**
 * The website runtimes' `?worker&url` imports (the fly-through runtimes and the 3D model
 * viewer, `site/asset.ts`): Vite builds each entry as one file the app serves, and the HTML
 * export fetches it to write into the site. This page has no app origin, so each entry gets
 * an address under the page's own (`/runtimes/<name>.js`, the entry's file name), which the
 * CLI answers with the file `bundleSiteRuntime` builds from the entry (src/resources.ts,
 * `siteRuntime`). `runtimes` collects name → entry for build.mjs. The page starts no
 * other worker through Vite's imports.
 * @param {Map<string, string>} runtimes
 */
const siteRuntimes = (runtimes) => ({
  name: 'site-runtimes',
  setup(b) {
    b.onResolve({ filter: /\?worker&url$/ }, (args) => ({
      path: resolve(args.resolveDir, args.path.slice(0, -'?worker&url'.length)),
      namespace: 'site-runtime',
    }))
    b.onLoad({ filter: /.*/, namespace: 'site-runtime' }, (args) => {
      const name = basename(args.path, extname(args.path))
      if (runtimes.get(name) && runtimes.get(name) !== args.path)
        throw new Error(`two website runtimes are named ${name}: ${args.path}`)
      runtimes.set(name, args.path)
      return {
        contents: `export default new URL(${JSON.stringify(`../runtimes/${name}.js`)}, import.meta.url).href`,
        loader: 'js',
      }
    })
  },
})

/**
 * One website runtime (an entry of `bundleDesignPage`'s `runtimes`): a single self-contained
 * ES module for the browser, as the app's worker pipeline builds it (its `import()`s
 * inlined, the app's build target), for the exported site to load alone
 * (docs/spec/fly-through.md, 5).
 * @param {string} entry
 * @returns {Promise<{ code: string, metafile: import('esbuild').Metafile }>}
 */
export async function bundleSiteRuntime(entry) {
  const { outputFiles, metafile } = await build({
    entryPoints: [entry],
    absWorkingDir: here,
    bundle: true,
    write: false,
    outfile: 'runtime.js',
    platform: 'browser',
    format: 'esm',
    target: ['es2022', 'chrome120', 'firefox120', 'safari17'],
    minify: true,
    legalComments: 'none',
    metafile: true,
    logLevel: 'error',
    loader: { '.css': 'empty', '.webp': 'empty', '.svg': 'text' },
  })
  return { code: outputFiles[0].text, metafile }
}

/**
 * @returns {Promise<{ code: string, metafile: import('esbuild').Metafile, runtimes: Map<string, string> }>}
 *   `runtimes`: the website runtimes the page names (`siteRuntimes`), by name, with their entries
 */
export async function bundleDesignPage() {
  const runtimes = new Map()
  const { outputFiles, metafile } = await build({
    entryPoints: [join(here, 'src', 'design-page.ts')],
    absWorkingDir: here,
    bundle: true,
    write: false,
    outfile: 'design-page.js',
    platform: 'browser',
    format: 'iife',
    target: 'chrome120',
    minify: true,
    legalComments: 'none',
    metafile: true,
    logLevel: 'error',
    conditions: ['svelte', 'browser'],
    // Vite-only: icon sets, environment flags and module-relative asset addresses. On the
    // secure page of a headless export (src/formats/headless-export.ts) the addresses are
    // under its own origin, where the CLI answers the GladOffice fonts (`../hosted/`) and the
    // font subsetter from local files; elsewhere they are fetched by nobody
    define: {
      'import.meta.glob': '__gladofficeNoGlob',
      'import.meta.env': '{}',
      'import.meta.url': '__gladofficeBase',
    },
    banner: {
      js: "var __gladofficeNoGlob = () => ({}); var __gladofficeBase = location.protocol === 'https:' ? location.origin + '/gladoffice/' : 'file:///gladoffice/';",
    },
    loader: {
      '.css': 'empty',
      '.woff': 'empty',
      '.woff2': 'empty',
      '.ttf': 'empty',
      '.png': 'empty',
      // other pictures; the 3D space fly-through's body maps are inlined by `pageAssets`
      '.webp': 'empty',
      '.svg': 'text',
    },
    plugins: [rawText, pageAssets, svelte, pdf2docxInBrowser, noNode, siteRuntimes(runtimes)],
  })
  return { code: outputFiles[0].text, metafile, runtimes }
}

/** one module of ours as a classic script defining `gladofficeCode`, or `extra`'s name */
async function codeScript(entry, extra = {}) {
  const { outputFiles } = await build({
    entryPoints: [entry],
    absWorkingDir: here,
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'gladofficeCode',
    platform: 'browser',
    target: 'es2022',
    minify: true,
    legalComments: 'none',
    logLevel: 'error',
    ...extra,
  })
  return outputFiles[0].text.trim()
}

/**
 * The code layer page's script (docs/spec/code-layer.md, 2 and 8): the page's window with the
 * worker that runs the author's script inside it as text, as apps/web/config/usercontent.ts
 * builds it for the content origin. build.mjs writes it to dist/code-page.js.
 */
export async function bundleCodePage() {
  const worker = await codeScript('@gladoffice/artboard/code/bootstrap', {
    footer: { js: 'gladofficeCode.listen(self)' },
  })
  return codeScript('@gladoffice/artboard/code/frame', {
    define: { GLADOFFICE_CODE_WORKER: JSON.stringify(worker) },
  })
}

/** The recorder of a drawing's own script (docs/spec/svg-record.md): dist/svg-record-page.js. */
export const bundleSvgRecordPage = () =>
  codeScript('@gladoffice/svg/record/page', { globalName: 'gladofficeRecord' })
