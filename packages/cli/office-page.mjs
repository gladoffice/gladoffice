// SPDX-License-Identifier: Apache-2.0
// Bundles the page scripts of the CLI's Word and Excel to PDF (src/exports/office.ts,
// docs/spec/conversions.md, Word and Excel to PDF): one per editor, its `mountEditor` with
// src/office-page.ts, in one classic script for the browser, with the stylesheets it
// imports injected. The files the editor fetches by address (workers, WebAssembly, fonts)
// are listed beside it as `files` and answered by the CLI at /asset/<name>. build.mjs
// writes them to dist/; a checkout running the sources bundles them in memory on first use
// (src/resources.ts).
import { build } from 'esbuild'
import { readFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { noNode, rawText, svelte } from './design-page.mjs'

const here = dirname(fileURLToPath(import.meta.url))

/** each editor's mount, as the app's editor runtime loads it (apps/web/src/editor-runtime.ts) */
export const OFFICE_EDITORS = {
  docs: '@gladoffice/docs/src/web/index.ts',
  sheets: '@gladoffice/sheets/src/web/index.ts',
}

/** where the page asks for a file it fetches by address */
const ASSET = '/asset/'

/**
 * The page runs the editor in English: the other interface languages' dictionaries, which
 * the editors load on demand, are left out (Docs' shards, Univer's locale packs).
 */
const DOCS_SHARD = /[\\/]docs-core[\\/]src[\\/]i18n[\\/](ai|app|ribbon)[\\/][^\\/]+\.ts$/
const UNIVER_LOCALE = /[\\/]locales?[\\/][a-z][a-z](-[A-Za-z]+)?(\.js)?$/
/** an English dictionary, which stays (esbuild's filters take no lookahead) */
const ENGLISH = /[\\/]en(-[A-Za-z]+)?(\.js|\.ts)?$/

function bundle(entry, files, format) {
  /** stylesheets as <style> elements, their @imports bundled; `?inline` as text */
  const css = {
    name: 'css',
    setup(b) {
      const text = async (path) =>
        (
          await build({
            entryPoints: [path],
            bundle: true,
            write: false,
            minify: true,
            logLevel: 'error',
            outfile: 'page.css',
            conditions: ['style', 'browser'],
            // fonts and pictures a stylesheet names: the editors declare the faces they draw
            // with in script, and the PDF reads them from there
            external: ['*.woff2', '*.woff', '*.ttf', '*.png', '*.svg', '*.jpg', '*.webp'],
          })
        ).outputFiles.find((f) => f.path.endsWith('.css')).text
      b.onResolve({ filter: /\?inline$/ }, async (args) => {
        const found = await b.resolve(args.path.replace(/\?inline$/, ''), {
          kind: args.kind,
          resolveDir: args.resolveDir,
        })
        return found.errors.length ? { errors: found.errors } : { path: found.path, namespace: 'css-inline' }
      })
      b.onLoad({ filter: /.*/, namespace: 'css-inline' }, async (args) => ({
        contents: await text(args.path),
        loader: 'text',
      }))
      b.onLoad({ filter: /\.css$/ }, async (args) => ({
        contents: `{const s=document.createElement('style');s.textContent=${JSON.stringify(await text(args.path))};document.head.append(s)}`,
        loader: 'js',
      }))
    },
  }

  /** a file served by address: its name in `files`, its address under /asset/ */
  const serve = (path) => {
    const name = basename(path)
    const known = files.get(name)
    if (known && known.path !== path) throw new Error(`two page files named ${name}`)
    files.set(name, { path })
    return ASSET + name
  }

  /** Vite's `?url` imports: the file's address */
  const url = {
    name: 'url',
    setup(b) {
      b.onResolve({ filter: /\?url$/ }, async (args) => {
        const found = await b.resolve(args.path.replace(/\?url$/, ''), {
          kind: args.kind,
          resolveDir: args.resolveDir,
        })
        return found.errors.length ? { errors: found.errors } : { path: found.path, namespace: 'url' }
      })
      b.onLoad({ filter: /.*/, namespace: 'url' }, (args) => ({
        contents: `export default ${JSON.stringify(serve(args.path))}`,
        loader: 'js',
      }))
    },
  }

  /**
   * `new URL('./file', import.meta.url)` in our own sources: a file's address under
   * /asset/, a worker module bundled on its own (ES module, as Vite makes it)
   */
  const moduleUrls = {
    name: 'module-urls',
    setup(b) {
      b.onLoad({ filter: /\.(ts|js|mjs)$/ }, async (args) => {
        if (/\.svelte\.(ts|js)$/.test(args.path) || /[\\/]node_modules[\\/]/.test(args.path))
          return undefined
        const source = readFileSync(args.path, 'utf8')
        if (!source.includes('import.meta.url')) return undefined
        const pattern = /new URL\(\s*(['"])([^'"]+)\1\s*,\s*import\.meta\.url\s*,?\s*\)/g
        const workers = []
        const contents = source.replace(pattern, (whole, _quote, relative) => {
          const path = join(dirname(args.path), relative)
          try {
            readFileSync(path)
          } catch {
            return whole
          }
          if (!/\.(ts|js|mjs)$/.test(relative))
            return `new URL(${JSON.stringify(serve(path))}, location.href)`
          const name = `worker-${basename(dirname(dirname(path)))}-${basename(path).replace(/\.ts$/, '.js')}`
          workers.push([name, path])
          return `new URL(${JSON.stringify(ASSET + name)}, location.href)`
        })
        for (const [name, path] of workers)
          if (!files.has(name)) {
            files.set(name, { text: '' })
            const worker = await bundle(path, files, 'esm')
            files.get(name).text = worker.code
            // its packages' licenses go with the page's (build.mjs)
            files.get(name).inputs = worker.metafile.inputs
          }
        return {
          contents,
          loader: args.path.endsWith('.ts') ? 'ts' : 'js',
          resolveDir: dirname(args.path),
        }
      })
    },
  }

  /** the dictionaries of the other interface languages: empty modules */
  const englishOnly = {
    name: 'english-only',
    setup(b) {
      b.onLoad({ filter: DOCS_SHARD }, (args) =>
        ENGLISH.test(args.path) ? undefined : { contents: 'export {}', loader: 'js' },
      )
      b.onResolve({ filter: UNIVER_LOCALE }, (args) =>
        args.kind === 'dynamic-import' && !ENGLISH.test(args.path)
          ? { path: args.path, namespace: 'english-only' }
          : undefined,
      )
      b.onLoad({ filter: /.*/, namespace: 'english-only' }, () => ({
        contents: 'export default {}',
        loader: 'js',
      }))
    },
  }

  return build({
    ...(typeof entry === 'string'
      ? { entryPoints: [entry] }
      : { stdin: { contents: entry.contents, resolveDir: here, loader: 'ts' } }),
    absWorkingDir: here,
    bundle: true,
    write: false,
    outfile: 'office-page.js',
    platform: 'browser',
    format,
    target: 'chrome120',
    minify: true,
    legalComments: 'none',
    metafile: true,
    logLevel: 'error',
    conditions: ['svelte', 'browser'],
    // Vite-only: environment flags and icon sets; the fonts site is the CLI's /fonts/
    define: {
      'import.meta.glob': '__gladofficeNoGlob',
      'import.meta.env': JSON.stringify({ GLADOFFICE_FONTS_URL: '/fonts/' }),
      'import.meta.url': '__gladofficeBase',
      'process.env.NODE_ENV': '"production"',
    },
    banner: {
      js: "var __gladofficeNoGlob = () => ({}); var __gladofficeBase = 'file:///gladoffice/';",
    },
    loader: { '.woff': 'empty', '.woff2': 'empty', '.ttf': 'empty', '.png': 'empty', '.svg': 'text' },
    plugins: [englishOnly, css, moduleUrls, url, rawText, svelte, noNode],
  }).then(({ outputFiles, metafile }) => ({ code: outputFiles[0].text, metafile }))
}

/**
 * The page script of one editor (`docs` or `sheets`) and the files it fetches by address:
 * name → the file on disk (`path`) or a bundled worker (`text`).
 * @param {'docs' | 'sheets'} kind
 * @returns {Promise<{ code: string, metafile: import('esbuild').Metafile, files: Map<string, { path?: string, text?: string, inputs?: object }> }>}
 */
export async function bundleOfficePage(kind) {
  const files = new Map()
  // the editor's mount handed to the page side; generated here, so the CLI's typecheck
  // does not take in the editor's sources
  const contents = `import { mountEditor } from ${JSON.stringify(OFFICE_EDITORS[kind])}
import { installOfficeExport } from './src/office-page.ts'
installOfficeExport(mountEditor)`
  const { code, metafile } = await bundle({ contents }, files, 'iife')
  for (const file of files.values()) Object.assign(metafile.inputs, file.inputs)
  return { code, metafile, files }
}
