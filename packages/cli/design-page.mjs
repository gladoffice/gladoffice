// SPDX-License-Identifier: Apache-2.0
// Bundles src/design-page.ts, the page script of the CLI's design and slide renderer, for
// the browser: the artboard canvas's PageRenderer (Svelte, compiled here) and its
// stylesheet in one classic script. build.mjs writes it to dist/design-page.js; a checkout
// running the sources builds it in memory on first use (src/resources.ts).
import { build, transform } from 'esbuild'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compile, compileModule } from 'svelte/compiler'

const here = dirname(fileURLToPath(import.meta.url))

/** Svelte components and rune modules, compiled for the browser with their styles injected. */
export const svelte = {
  name: 'svelte',
  setup(b) {
    b.onLoad({ filter: /\.svelte$/ }, (args) => ({
      contents: compile(readFileSync(args.path, 'utf8'), {
        filename: args.path,
        css: 'injected',
        generate: 'client',
      }).js.code,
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
export const bodyMaps = {
  name: 'body-maps',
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
  },
}

/** Node built-ins some shared modules name for their Node paths: never reached in the page. */
export const noNode = {
  name: 'no-node',
  setup(b) {
    b.onResolve({ filter: /^node:/ }, (args) => ({ path: args.path, namespace: 'no-node' }))
    b.onLoad({ filter: /.*/, namespace: 'no-node' }, () => ({
      contents: 'export default {}',
      loader: 'js',
    }))
  },
}

/**
 * Vite's worker imports (`?worker`, `?worker&url`): the page starts no worker of ours (the
 * video export draws its frames on the page when its worker cannot start), so an empty
 * address; a 3-D clip's viewer is the one that names one.
 */
const noWorker = {
  name: 'no-worker',
  setup(b) {
    b.onResolve({ filter: /\?worker(&url)?$/ }, (args) => ({
      path: args.path,
      namespace: 'no-worker',
    }))
    b.onLoad({ filter: /.*/, namespace: 'no-worker' }, () => ({
      contents: "export default ''",
      loader: 'js',
    }))
  },
}

/** @returns {Promise<{ code: string, metafile: import('esbuild').Metafile }>} */
export async function bundleDesignPage() {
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
      // other pictures; the 3D space fly-through's body maps are inlined by `bodyMaps`
      '.webp': 'empty',
      '.svg': 'text',
    },
    plugins: [rawText, bodyMaps, svelte, noNode, noWorker],
  })
  return { code: outputFiles[0].text, metafile }
}
