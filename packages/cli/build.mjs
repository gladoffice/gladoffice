// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// Bundles the CLI and every workspace engine it uses into one CommonJS file,
// dist/gladoffice.cjs, and copies the runtime assets beside it: the PDFium and
// spreadsheet WASM binaries, the music MP3 encoder and synthesizer data, the agent skill, the design catalog, the page script
// that draws diagrams in a local browser (diagram-page.mjs), the one that draws designs and
// decks with the canvas's renderer (design-page.mjs) and the licenses
// (THIRD-PARTY-LICENSES.txt lists every bundled npm package).
// jsdom stays external (it reads its own files at run time) and is
// the package's only runtime dependency.
import { build } from 'esbuild'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { loadCatalog } from '../templates/scripts/validate-core.mjs'
import { bundleDiagramPage } from './diagram-page.mjs'
import { bundleDesignPage } from './design-page.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const repo = resolve(here, '..', '..')
const dist = join(here, 'dist')
const { version } = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8'))

export const CLI_BUNDLE = join(dist, 'gladoffice.cjs')

// Vite's `?raw` text imports (the pptx op guides are markdown files)
const rawText = {
  name: 'raw-text',
  setup(b) {
    b.onResolve({ filter: /\?raw$/ }, (args) => ({
      path: resolve(args.resolveDir, args.path.replace(/\?raw$/, '')),
      namespace: 'raw-text',
    }))
    b.onLoad({ filter: /.*/, namespace: 'raw-text' }, async (args) => ({
      contents: readFileSync(args.path, 'utf8'),
      loader: 'text',
    }))
  },
}

// Vite's `?url` asset imports: the CLI reads those files from disk (src/resources.ts)
const assetUrl = {
  name: 'asset-url',
  setup(b) {
    b.onResolve({ filter: /\?url$/ }, (args) => ({ path: args.path, namespace: 'asset-url' }))
    b.onLoad({ filter: /.*/, namespace: 'asset-url' }, () => ({
      contents: 'export default ""',
      loader: 'js',
    }))
  },
}

const bravura = (file) =>
  createRequire(join(repo, 'apps/music/package.json')).resolve(`@vexflow-fonts/bravura/${file}`)

/** Files copied next to the bundle: [source, path under dist/]. */
function assets() {
  const require = createRequire(join(here, 'package.json'))
  return [
    [require.resolve('@embedpdf/pdfium/pdfium.wasm'), 'pdfium.wasm'],
    [
      join(repo, 'packages/xlsx-wasm/generated/gladoffice_xlsx_wasm_bg.wasm'),
      'gladoffice_xlsx_wasm_bg.wasm',
    ],
    [join(repo, 'skills/gladoffice/SKILL.md'), 'skills/gladoffice/SKILL.md'],
    // music: the editor's MP3 encoder and the synthesizer's data files (docs/spec/music.md)
    [join(repo, 'apps/music/src/rusty_mp3.wasm'), 'rusty_mp3.wasm'],
    // the music font the score export draws as paths (SIL OFL 1.1), with its licence
    [bravura('bravura.woff2'), 'bravura.woff2'],
    [bravura('LICENSE.txt'), 'bravura-LICENSE.txt'],
    ...readdirSync(join(repo, 'packages/music-core/models')).map((name) => [
      join(repo, 'packages/music-core/models', name),
      `music-models/${name}`,
    ]),
    [join(repo, 'LICENSE-APACHE'), 'LICENSE-APACHE'],
    [join(repo, 'LICENSE-APACHE'), 'LICENSE-APACHE'],
    [join(repo, 'NOTICE'), 'NOTICE'],
  ]
}

async function bundle() {
  const missing = assets().filter(([from]) => !existsSync(from))
  if (missing.length) {
    throw new Error(
      `missing build inputs:\n${missing.map(([from]) => `  ${from}`).join('\n')}\n` +
        'run `bun run build:wasm` at the repository root for the spreadsheet engine',
    )
  }
  // a checkout's bin/gladoffice may be running the old bundle: only a release build (prepack) starts clean
  if (process.argv.includes('--clean')) rmSync(dist, { recursive: true, force: true })
  const { metafile } = await build({
    entryPoints: [join(here, 'src/cli.ts')],
    // metafile paths (the license list) are relative to this folder, whatever the caller's cwd
    absWorkingDir: here,
    outfile: CLI_BUNDLE,
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    logLevel: 'warning',
    // esbuild leaves import.meta empty in cjs output; deps use import.meta.url
    // for asset lookups, so give them the bundle's own location.
    define: {
      'import.meta.url': '__cliImportMetaUrl',
      // Vite-only: the music library's strings fall back to English, its files to the CLI's reader
      'import.meta.glob': '__cliImportMetaGlob',
      'import.meta.env': '__cliImportMetaEnv',
      __GLADOFFICE_VERSION__: JSON.stringify(version),
    },
    banner: {
      js: "const __cliImportMetaUrl = require('node:url').pathToFileURL(__filename).href; const __cliImportMetaGlob = () => ({}); const __cliImportMetaEnv = {};",
    },
    jsx: 'automatic',
    // third-party licenses go to THIRD-PARTY-LICENSES.txt (below), not into the bundle
    legalComments: 'none',
    metafile: true,
    external: ['jsdom'],
    loader: {
      '.css': 'empty',
      '.ttf': 'empty',
      '.woff': 'empty',
      '.woff2': 'empty',
      '.svg': 'empty',
      '.png': 'empty',
    },
    plugins: [rawText, assetUrl],
  })
  for (const [from, to] of assets()) {
    mkdirSync(dirname(join(dist, to)), { recursive: true })
    copyFileSync(from, join(dist, to))
  }
  writeFileSync(join(dist, 'design-catalog.json'), JSON.stringify(designCatalog()))
  // Mermaid and WaveDrom for the headless browser that draws diagrams (src/formats/diagrams.ts)
  const page = await bundleDiagramPage()
  writeFileSync(join(dist, 'diagram-page.js'), page.code)
  // the canvas's PageRenderer for the headless browser that draws designs and decks
  // (src/formats/design-render.ts)
  const designPage = await bundleDesignPage()
  writeFileSync(join(dist, 'design-page.js'), designPage.code)
  writeFileSync(
    join(dist, 'THIRD-PARTY-LICENSES.txt'),
    thirdPartyLicenses({
      inputs: { ...metafile.inputs, ...page.metafile.inputs, ...designPage.metafile.inputs },
    }),
  )
}

/** Name, version, license and license text of every npm package the bundle contains. */
function thirdPartyLicenses(metafile) {
  const dirs = new Set()
  for (const input of Object.keys(metafile.inputs)) {
    const m = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(input)
    if (m) dirs.add(resolve(here, m[1]))
  }
  const sections = []
  for (const dir of [...dirs].sort()) {
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)/i.test(f))
    const text = file ? readFileSync(join(dir, file), 'utf8').trim() : `License: ${pkg.license}`
    sections.push(`${pkg.name}@${pkg.version} (${pkg.license ?? 'see text'})\n\n${text}`)
  }
  return (
    'gladoffice bundles the following third-party packages.\n\n' +
    sections.join(`\n\n${'-'.repeat(72)}\n\n`) +
    '\n'
  )
}

/**
 * The design validator's catalog (packages/templates/scripts/validate-core.mjs
 * reads it from the editor and template sources, which do not ship): fonts
 * with their script subsets, shape ids and template categories.
 */
function designCatalog() {
  const c = loadCatalog()
  return {
    fonts: [...c.FONTS],
    fontScripts: Object.fromEntries([...c.FONT_SCRIPTS].map(([f, s]) => [f, [...s]])),
    fontAxes: Object.fromEntries(c.FONT_AXES),
    shapes: [...c.SHAPE_IDS],
    categories: [...c.CATEGORIES],
  }
}

// imported by tests, which only want the constants above
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await bundle()
