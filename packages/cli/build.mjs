// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// Bundles the CLI and every workspace engine it uses into ES module chunks in dist/: the
// entry dist/gladoffice.mjs holds what starts without an engine (the argument parser, the
// command list, bridge-host, live, mcp install, skill and the MCP server up to tools/list),
// every other command loads its engine chunks on first use (docs/spec/agent-connector.md#startup).
// It writes the MCP tools' typed op schemas, the guide search lexicon, the chunk inputs
// (dist/build-meta.json, for tests/startup.test.ts) and copies the runtime assets beside it: the PDFium and
// spreadsheet WASM binaries, onnxruntime-web's runtime (speech and the cut-out model), the
// cut-out model, the Draco decoder, tesseract.js's OCR worker and core (ocr/), the music
// MP3 encoder and synthesizer data, the agent skills, the design catalog, the page script
// that draws diagrams in a local browser (diagram-page.mjs), the one that draws designs and
// decks with the canvas's renderer (design-page.mjs), the website runtimes its HTML export
// writes (site-runtimes/) and the licenses
// (THIRD-PARTY-LICENSES.txt lists every bundled npm package).
// jsdom stays external (it reads its own files at run time) and is
// the package's only runtime dependency.
import { build } from 'esbuild'
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { brotliCompressSync, constants as zlib } from 'node:zlib'
import { loadCatalog } from '@gladoffice/templates/validate-core'
import { carriedPackages, requireLicense, rustComponents } from '../../tools/gen-web-notices.mjs'
import { bundleDiagramPage } from './diagram-page.mjs'
import {
  bundleCodePage,
  bundleDesignPage,
  bundleSiteRuntime,
  bundleSvgRecordPage,
} from './design-page.mjs'
import { bundleOfficePages, FEATURE_DEFINES } from './office-page.mjs'
import { PDF_FALLBACK_FAMILIES } from './src/bundled-font-families.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const repo = resolve(here, '..', '..')
const dist = join(here, 'dist')
const { version } = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8'))

export const CLI_BUNDLE = join(dist, 'gladoffice.mjs')

/**
 * What every chunk needs from CommonJS: `require` (jsdom stays external and is required),
 * `__filename` and `__dirname` (the CLI finds its assets beside the chunks). The names of the
 * last two are private so a bundled module's own `__dirname` constant cannot clash with them.
 */
const CHUNK_BANNER = [
  "import { createRequire as __cliCreateRequire } from 'node:module';",
  "import { fileURLToPath as __cliFileURLToPath } from 'node:url';",
  "import { dirname as __cliPathDirname } from 'node:path';",
  'const require = __cliCreateRequire(import.meta.url);',
  'const __cliFilename = __cliFileURLToPath(import.meta.url);',
  'const __cliDirname = __cliPathDirname(__cliFilename);',
  'const __cliImportMetaGlob = () => ({});',
  'const __cliImportMetaEnv = {};',
].join(' ')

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

// The Traditional Chinese converters (tools/zh-tw.mjs and opencc-js; with the TypeScript
// compiler zh-tw.mjs loads, about 12 MB) are build tools. The design validator's vocabulary
// readers and the template translation helpers import them for names and texts the CLI
// never computes, so the bundle gets stubs that refuse to run (docs/spec/architecture.md,
// The gladoffice npm package; tests/dist.test.ts).
const ZH_TW = resolve(repo, 'tools', 'zh-tw.mjs')
const NOT_IN_CLI =
  "const missing = () => { throw new Error('Traditional Chinese conversion is a build tool, not part of the gladoffice CLI') }"
const noZhTw = {
  name: 'no-zh-tw',
  setup(b) {
    b.onResolve({ filter: /zh-tw\.mjs$/ }, (args) =>
      resolve(args.resolveDir, args.path) === ZH_TW
        ? { path: 'zh-tw', namespace: 'no-zh-tw' }
        : undefined,
    )
    b.onResolve({ filter: /^opencc-js(\/.*)?$/ }, () => ({ path: 'opencc', namespace: 'no-zh-tw' }))
    b.onLoad({ filter: /.*/, namespace: 'no-zh-tw' }, (args) => ({
      contents:
        args.path === 'zh-tw'
          ? `${NOT_IN_CLI}\nexport const toTraditional = missing\nexport const s2twp = missing`
          : `${NOT_IN_CLI}\nexport const Converter = missing`,
      loader: 'js',
    }))
  },
}

/**
 * Modules the chunks would carry and no command runs (docs/spec/architecture.md, The
 * gladoffice npm package; tests/dist.test.ts):
 * - the Docs and SVG Vector editors' dictionaries beside English: the CLI speaks English. The
 *   stub throws, which both editors' loaders take for a failed download;
 * - node-fetch, tesseract.js's fallback for a Node without fetch.
 */
const EDITOR_DICTIONARY =
  /[\\/](docs-core[\\/]src[\\/]i18n[\\/](ai|app|editor|ribbon|table)|apps[\\/]svg[\\/]src[\\/]i18n)[\\/][a-z][a-z](-TW)?\.ts$/
const notRun = {
  name: 'not-run',
  setup(b) {
    b.onLoad({ filter: EDITOR_DICTIONARY }, (args) =>
      basename(args.path) === 'en.ts'
        ? undefined
        : { contents: "throw new Error('the gladoffice CLI speaks English')", loader: 'js' },
    )
    b.onResolve({ filter: /^node-fetch$/ }, () => ({ path: 'node-fetch', namespace: 'not-run' }))
    b.onLoad({ filter: /.*/, namespace: 'not-run' }, () => ({
      contents: "throw new Error('Node has fetch')",
      loader: 'js',
    }))
  },
}

// lucide's `main` is a CommonJS table of every icon, held beside the ES icons the drawings'
// catalogue imports: one build for both. Not an alias: that would take lucide's subpaths too.
const LUCIDE = join(repo, 'node_modules/lucide/dist/esm/lucide.mjs')
const lucideOnce = {
  name: 'lucide-once',
  setup(b) {
    b.onResolve({ filter: /^lucide$/ }, () => ({ path: LUCIDE, sideEffects: false }))
  },
}

// Vite asset and worker URLs: the Node CLI reads assets from disk. Its browser page
// bundles the website runtimes separately (design-page.mjs).
const assetUrl = {
  name: 'asset-url',
  setup(b) {
    b.onResolve({ filter: /\?(?:worker&)?url$/ }, (args) => ({
      path: args.path,
      namespace: 'asset-url',
    }))
    b.onLoad({ filter: /.*/, namespace: 'asset-url' }, () => ({
      contents: 'export default ""',
      loader: 'js',
    }))
  },
}

// The Word engine loads JSZip with import(). It has no ES build to alias (esbuildOptions), so
// that import gets this module: a chunk with the package's default as a real export.
const jszipOnUse = {
  name: 'jszip-on-use',
  setup(b) {
    b.onResolve({ filter: /^jszip$/ }, (args) =>
      args.kind === 'dynamic-import' ? { path: 'jszip', namespace: 'jszip-on-use' } : undefined,
    )
    b.onLoad({ filter: /.*/, namespace: 'jszip-on-use' }, () => ({
      contents: "export { default } from 'jszip'",
      resolveDir: here,
    }))
  },
}

/**
 * The image editor's registries (its adjustments, the AI's filter lookup) find their modules
 * with Vite's eager `import.meta.glob`: in its files those calls become static imports here, so
 * the CLI's image ops have every adjustment and filter. Only `dir/*suffix` patterns and `!`
 * exclusions, as those files write them; every other glob keeps the `define` shim below.
 */
const PICTURE_SRC = join(repo, 'packages/image-editor/src')
const EAGER_GLOB =
  /import\.meta\.glob(?:<[^>]*>)?\(\s*(\[[^\]]*\]|'[^']*')\s*,\s*\{\s*eager:\s*true\s*\}\s*,?\s*\)/g

/** the source with each eager glob call replaced by an object of its modules, imported statically */
export function expandEagerGlobs(source, dir) {
  const imports = []
  const code = source.replace(EAGER_GLOB, (_call, list) => {
    // a comment in the list may hold an apostrophe
    const patterns = [...list.replace(/\/\/.*$/gm, '').matchAll(/'([^']+)'/g)].map((m) => m[1])
    const skip = new Set(patterns.filter((p) => p.startsWith('!')).map((p) => p.slice(1)))
    const files = patterns
      .filter((p) => !p.startsWith('!'))
      .flatMap((pattern) => {
        const at = pattern.lastIndexOf('/')
        const folder = pattern.slice(0, at)
        const [head, tail] = pattern.slice(at + 1).split('*')
        return readdirSync(resolve(dir, folder))
          .filter((name) => name.startsWith(head) && name.endsWith(tail))
          .sort()
          .map((name) => `${folder}/${name}`)
      })
      .filter((path) => !skip.has(path))
    const entries = files.map((path) => {
      const id = `__cliGlob${imports.length}`
      imports.push(`import * as ${id} from ${JSON.stringify(path)};`)
      return `${JSON.stringify(path)}: ${id}`
    })
    return `{ ${entries.join(', ')} }`
  })
  return code === source ? null : `${imports.join('\n')}\n${code}`
}

const eagerGlobs = {
  name: 'eager-globs',
  setup(b) {
    b.onLoad({ filter: /\.ts$/ }, (args) => {
      if (!args.path.startsWith(PICTURE_SRC)) return undefined
      const contents = expandEagerGlobs(readFileSync(args.path, 'utf8'), dirname(args.path))
      return contents === null ? undefined : { contents, loader: 'ts' }
    })
  },
}

const bravura = (file) =>
  createRequire(join(repo, 'apps/music/package.json')).resolve(`@vexflow-fonts/bravura/${file}`)

const hostedFonts = join(repo, 'packages/fonts/hosted')

function requireFontInput(file) {
  if (!existsSync(file))
    throw new Error(
      `Missing ${file}. Run \`bun run assets:fetch --group fonts\` at the repository root.`,
    )
}

/**
 * Files copied next to the bundle: [source, path under dist/]. A release build (`--clean`,
 * prepack) needs every file of the carried font families; a dev build goes on without one.
 */
export function assets(hosted = hostedFonts, release = process.argv.includes('--clean')) {
  requireFontInput(join(hosted, 'manifest.json'))
  const require = createRequire(join(here, 'package.json'))
  const ttsRequire = createRequire(join(repo, 'packages/tts/package.json'))
  return [
    [require.resolve('@embedpdf/pdfium/pdfium.wasm'), 'pdfium.wasm'],
    ...['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm'].map((name) => [
      ttsRequire.resolve(`onnxruntime-web/${name}`),
      name,
    ]),
    [
      join(repo, 'packages/xlsx-wasm/generated/gladoffice_xlsx_wasm_bg.wasm'),
      'gladoffice_xlsx_wasm_bg.wasm',
    ],
    // Trace image's curve tracer, for svg apply's traceImage (src/resources.ts)
    [join(repo, 'packages/trace-wasm/generated/trace.wasm'), 'trace.wasm'],
    // resvg, which draws image apply's text op (src/resources.ts; MPL-2.0, its licence and its
    // Rust crates' in THIRD-PARTY-LICENSES.txt with the bundled JavaScript)
    [require.resolve('@resvg/resvg-wasm/index_bg.wasm'), 'resvg.wasm'],
    // ZXing-C++, which reads QR codes for `everyday qr_read` (src/resources.ts; Apache-2.0, its
    // licence in THIRD-PARTY-LICENSES.txt with the bundled JavaScript)
    [
      createRequire(join(repo, 'packages/tools-core/package.json')).resolve(
        'zxing-wasm/reader/zxing_reader.wasm',
      ),
      'zxing_reader.wasm',
    ],
    // the agent skills `skill install` and `setup` copy (docs/spec/ai.md, The design skill)
    ...['gladoffice', 'gladoffice-design'].flatMap((skill) =>
      readdirSync(join(repo, 'skills', skill)).map((name) => [
        join(repo, 'skills', skill, name),
        `skills/${skill}/${name}`,
      ]),
    ),
    // the font finder's descriptors, for image apply's recognizeText (docs/spec/fonts.md)
    [join(repo, 'packages/fonts/src/identify/font-shapes.bin'), 'font-shapes.bin'],
    // music: the editor's MP3 encoder and the synthesizer's data files (docs/spec/music.md)
    [join(repo, 'packages/audio-core/src/encoders/rusty_mp3.wasm'), 'rusty_mp3.wasm'],
    // the bundled AAC-LC encoder an MP4's sound needs where Chrome has none (fdk-aac-free,
    // unmodified; its licence travels with it, the source offer is in NOTICE.md)
    [join(repo, 'packages/audio-core/src/encoders/fdk_aac.wasm'), 'fdk_aac.wasm'],
    [join(repo, 'tools/aac-wasm/LICENSE-FDK-AAC.txt'), 'fdk_aac-LICENSE.txt'],
    // the image editor's AVIF encoder, for image apply and convert --to avif (src/resources.ts)
    [join(repo, 'node_modules/@jsquash/avif/codec/enc/avif_enc.wasm'), 'avif_enc.wasm'],
    // libavif and libaom (BSD-2, with AOM's patent licence) travel with the encoder built from them
    ...['libavif-LICENSE.txt', 'libaom-LICENSE.txt', 'libaom-PATENTS.txt'].map((name) => [
      join(repo, 'tools/web-notices/licenses', name),
      name,
    ]),
    // the music font the score export draws as paths (SIL OFL 1.1), with its licence
    [bravura('bravura.woff2'), 'bravura.woff2'],
    [bravura('LICENSE.txt'), 'bravura-LICENSE.txt'],
    ...readdirSync(join(repo, 'packages/music-core/models')).map((name) => [
      join(repo, 'packages/music-core/models', name),
      `music-models/${name}`,
    ]),
    // Remove Background's cut-out model (U²-Net small, fp16) and its licences, for image
    // apply's selectSubject and removeBackground (src/resources.ts, cutoutModelDir)
    ...['u2netp_fp16.onnx', 'LICENSE-U-2-Net', 'LICENSE-rembg.txt'].map((name) => [
      join(repo, 'packages/cutout/assets', name),
      `cutout/${name}`,
    ]),
    // the Draco decoder three's glTF reader loads for compressed models (src/resources.ts)
    ...['draco_wasm_wrapper.js', 'draco_decoder.wasm'].map((name) => [
      createRequire(join(repo, 'packages/scene3d-core/package.json')).resolve(
        `three/examples/jsm/libs/draco/gltf/${name}`,
      ),
      `draco/${name}`,
    ]),
    // the font subsetter the design page's PDF export fetches (src/resources.ts; MIT), with
    // its licence
    [join(repo, 'node_modules/harfbuzzjs/dist/harfbuzz-subset.wasm'), 'harfbuzz-subset.wasm'],
    [join(repo, 'node_modules/harfbuzzjs/LICENSE'), 'harfbuzz-subset-LICENSE.txt'],
    // The PDF editor's own Unicode decoration font, used offline. Its other one, for rare
    // Chinese characters, is downloaded when a text needs it (src/rare-han-pin.ts)
    ...['NotoSans-Regular.ttf', 'NotoSans-OFL.txt'].map((name) => [
      join(repo, 'apps/pdf/assets/fonts', name),
      `pdf-fonts/${name}`,
    ]),
    // the script fallbacks and Source Serif 4 (SIL OFL 1.1, OFL.txt beside them): a face for
    // every script of the UI languages, and the music score PDF's shaped words offline. The
    // hosted pack's Source Serif 4 licence lacks Adobe's copyright line and Reserved Font
    // Name, which OFL 2 needs with every copy: the package carries the complete text
    ...PDF_FALLBACK_FAMILIES.flatMap((slug) => {
      const dir = join(hosted, slug)
      if (release) {
        const faces = join(dir, 'faces.json')
        requireFontInput(faces)
        for (const { file } of JSON.parse(readFileSync(faces, 'utf8')).faces)
          requireFontInput(join(dir, file))
      }
      return (existsSync(dir) ? readdirSync(dir) : []).map((name) => [
        slug === 'sourceserif4' && name === 'OFL.txt'
          ? join(here, 'licenses/sourceserif4-OFL.txt')
          : join(dir, name),
        `pdf-fonts/${slug}/${name}`,
      ])
    }),
    // the metric-compatible faces the Word and Excel PDF pages ship in office-files/: Carlito
    // GO and Liberation under SIL OFL 1.1 (this text), Caladea under Apache-2.0 (LICENSE)
    [join(repo, 'apps/docs/src/renderer/fonts/LICENSE-OFL.txt'), 'office-fonts-LICENSE.txt'],
    [join(repo, 'LICENSE'), 'LICENSE'],
    // the template library's licence (MIT): the bundle carries its validator and catalogue
    [join(repo, 'packages/templates/LICENSE'), 'LICENSE-MIT'],
    [join(repo, 'NOTICE.md'), 'NOTICE.md'],
  ]
}

/**
 * The modules the entry loads with import(): every command's `-run` module and the MCP
 * server's, each an entry with a fixed file name (dist/lazy-commands-audio-run.mjs), so a
 * rebuild under a running MCP server overwrites the same files and the server's next lazy
 * import of one loads the new code instead of failing on a pruned hashed chunk
 * (docs/spec/agent-connector.md#startup). Found in the command definitions' source.
 */
export function lazyEntries() {
  const commands = join(here, 'src', 'commands')
  const entries = {}
  for (const file of readdirSync(commands)) {
    if (!file.endsWith('.ts') || file.endsWith('-run.ts')) continue
    const source = readFileSync(join(commands, file), 'utf8')
    for (const [, target] of source.matchAll(/import\(\s*'(\.{1,2}\/[^']+)'\s*\)/g)) {
      const path = resolve(commands, `${target}.ts`)
      const name = path.slice(join(here, 'src').length + 1, -'.ts'.length).replace(/[\\/]/g, '-')
      entries[`lazy-${name}`] = path
    }
  }
  return entries
}

/**
 * esbuild's options for the CLI's chunks, without the entry and the output folder
 * @returns {import('esbuild').BuildOptions}
 */
export function esbuildOptions() {
  return {
    // metafile paths (the license list) are relative to this folder, whatever the caller's cwd
    absWorkingDir: here,
    // flat: the chunks find their assets beside them, as the single bundle did
    chunkNames: 'chunk-[hash]',
    // the entries' names carry no hash: see lazyEntries
    entryNames: '[name]',
    outExtension: { '.js': '.mjs' },
    bundle: true,
    splitting: true,
    platform: 'node',
    target: 'node22',
    format: 'esm',
    logLevel: 'warning',
    define: {
      __filename: '__cliFilename',
      __dirname: '__cliDirname',
      // Vite-only: the music library's strings fall back to English, its files to the CLI's reader
      'import.meta.glob': '__cliImportMetaGlob',
      // the feature switches (docs/spec/architecture.md, Feature switches)
      ...FEATURE_DEFINES,
      'import.meta.env': '__cliImportMetaEnv',
      // Colorize ships in Beta: off unless set to on and its pack is there, as the web build
      // decides (apps/web/config/heavy-files.ts; docs/spec/image-editor.md, Colorize). The
      // file is COLORIZE_MODEL_FILE of @gladoffice/cutout/folder, which plain Node cannot import
      'import.meta.env.GLADOFFICE_COLORIZE': JSON.stringify(
        process.env.GLADOFFICE_COLORIZE === 'on' &&
          existsSync(resolve(here, '../cutout/colorize/ddcolor-tiny_fp16.onnx'))
          ? 'on'
          : 'off',
      ),
      __GLADOFFICE_VERSION__: JSON.stringify(version),
    },
    banner: { js: CHUNK_BANNER },
    jsx: 'automatic',
    // names stay: a stack trace in a bug report still says where
    minifyWhitespace: true,
    minifySyntax: true,
    // Node reads a module as UTF-8: a Chinese character stays 3 bytes, not a 6-byte escape
    charset: 'utf8',
    // third-party licenses go to THIRD-PARTY-LICENSES.txt (below), not into the bundle
    legalComments: 'none',
    metafile: true,
    external: ['jsdom'],
    // The ES builds of the CommonJS packages a chunk loads with `await import(…)`: a CommonJS
    // module split into its own chunk exports only `default`, so `const { PDFDocument } =
    // await import('pdf-lib')` found nothing (tests/dist.test.ts).
    alias: {
      'pdf-lib': 'pdf-lib/es/index.js',
      '@pdf-lib/fontkit': '@pdf-lib/fontkit/dist/fontkit.es.js',
      // no `exports`: its `main` is a UMD build that requires three's deprecated CommonJS
      // entry; its ES source imports the one three the 3D core uses (tests/model3d-bundle.test.ts)
      'three-bvh-csg': 'three-bvh-csg/src/index.js',
      // the SVG boolean ops load it with import() (apps/svg/src/agent/boolean.ts)
      'polygon-clipping': 'polygon-clipping/dist/polygon-clipping.esm.js',
      // Code & Text's data Save As loads it with import() (apps/code/src/convert/data.ts)
      // (its `exports` give Node the CommonJS build and keep the ES one out of reach by name)
      yaml: '../../node_modules/yaml/browser/index.js',
    },
    loader: {
      '.css': 'empty',
      '.ttf': 'empty',
      '.woff': 'empty',
      '.woff2': 'empty',
      '.svg': 'empty',
      '.png': 'empty',
      // the image editor's dialogs, which the adjustments load in the app only
      '.svelte': 'empty',
    },
    plugins: [rawText, assetUrl, eagerGlobs, noZhTw, notRun, lucideOnce, jszipOnUse],
  }
}

/**
 * The style data named styles need (style_prompt, design create --style, guide style;
 * docs/spec/agent-connector.md, What the package carries): stylepick's static data, made by
 * its own build when no web build has made it (as apps/web/config/stylepick-data.ts does).
 * The package carries the English prompts and briefs only (about 6 MB).
 */
function styleData() {
  const stylepick = join(repo, 'packages/stylepick')
  const hash = () =>
    /DATA_HASH = '(\w+)'/.exec(readFileSync(join(stylepick, 'src/engine/data-hash.ts'), 'utf8'))[1]
  if (!existsSync(join(stylepick, 'dist/static', hash(), 'prompt', 'en'))) {
    // The style prompts need each named family's face metadata to list its downloads.
    const prompts = JSON.parse(readFileSync(join(stylepick, 'data/google-fonts.json'), 'utf8'))
    const manifest = join(hostedFonts, 'manifest.json')
    requireFontInput(manifest)
    const { families } = JSON.parse(readFileSync(manifest, 'utf8'))
    for (const name of Object.keys(prompts)) {
      // a manifest fetched before the family was hosted has no entry for it
      if (!families[name])
        throw new Error(
          `${manifest} has no entry for "${name}". Run \`bun run assets:fetch --replace --group fonts\` at the repository root.`,
        )
      requireFontInput(join(hostedFonts, families[name].slug, 'faces.json'))
    }
    const made = spawnSync('bun', ['tools/engine/build-static.ts'], {
      cwd: stylepick,
      stdio: ['ignore', 'ignore', 'inherit'],
    })
    if (made.status !== 0) throw new Error("stylepick's tools/engine/build-static.ts failed")
  }
  return { hash: hash(), dir: join(stylepick, 'dist/static', hash()) }
}

async function bundle() {
  const inputs = assets()
  const missing = inputs.filter(([from]) => !existsSync(from))
  if (missing.length) {
    throw new Error(
      `missing build inputs:\n${missing.map(([from]) => `  ${from}`).join('\n')}\n` +
        'run `bun run build:wasm` at the repository root for the spreadsheet engine and the image tracer ' +
        '(it needs the Rust wasm32 toolchain; or copy the generated/ folders from a checkout that has them)',
    )
  }
  // before the bundle: stylepick's build may write the data hash the bundle inlines
  const styles = styleData()
  // a checkout's bin/gladoffice may be running the old bundle: only a release build (prepack) starts clean
  if (process.argv.includes('--clean')) rmSync(dist, { recursive: true, force: true })
  const previous = previousOutputs()
  const { metafile } = await build({
    ...esbuildOptions(),
    entryPoints: { gladoffice: join(here, 'src/cli.ts'), ...lazyEntries() },
    outdir: dist,
  })
  const written = Object.keys(metafile.outputs).map((out) => basename(out))
  for (const name of staleChunks(readdirSync(dist), written, previous))
    rmSync(join(dist, name), { force: true })
  const { schemas, lexicon } = guideData()
  writeFileSync(join(dist, 'mcp-schemas.json'), JSON.stringify(schemas))
  writeFileSync(
    join(dist, 'guide-lexicon.json.br'),
    brotliCompressSync(JSON.stringify(lexicon), {
      params: { [zlib.BROTLI_PARAM_QUALITY]: 6 },
    }),
  )
  rmSync(join(dist, 'lexicon'), { recursive: true, force: true })
  for (const [from, to] of assets()) {
    mkdirSync(dirname(join(dist, to)), { recursive: true })
    cpSync(from, join(dist, to))
  }
  // the public holidays `everyday` reads a country at a time (src/resources.ts): 2.2 MB as JSON
  const holidays = join(repo, 'packages/tools-core/src/holidays/data')
  rmSync(join(dist, 'holidays'), { recursive: true, force: true })
  mkdirSync(join(dist, 'holidays'))
  for (const name of readdirSync(holidays))
    writeFileSync(
      join(dist, 'holidays', `${name}.br`),
      brotliCompressSync(readFileSync(join(holidays, name))),
    )
  writeFileSync(join(dist, 'design-catalog.json'), JSON.stringify(designCatalog()))
  rmSync(join(dist, 'stylepick'), { recursive: true, force: true })
  // with the never lists' sentences for the final check (stylepick.md 8.1, Final check)
  for (const kind of ['prompt', 'brief', 'never'])
    cpSync(join(styles.dir, kind, 'en'), join(dist, 'stylepick', styles.hash, kind, 'en'), {
      recursive: true,
    })
  // the numeric prompt fields, the same in every language (stylepick.md 8.1, Prompt fields)
  cpSync(join(styles.dir, 'fields'), join(dist, 'stylepick', styles.hash, 'fields'), {
    recursive: true,
  })
  // Mermaid and WaveDrom for the headless browser that draws diagrams (src/formats/diagrams.ts)
  const page = await bundleDiagramPage()
  writeFileSync(join(dist, 'diagram-page.js'), page.code)
  // the canvas's PageRenderer for the headless browser that draws designs and decks
  // (src/formats/design-render.ts)
  const designPage = await bundleDesignPage()
  writeFileSync(join(dist, 'design-page.js'), designPage.code)
  // the code layer's page, which that page frames for --run-code (src/code-page.ts)
  writeFileSync(join(dist, 'code-page.js'), await bundleCodePage())
  // the page that runs a drawing's own script for svg apply's recordScript (same file)
  writeFileSync(join(dist, 'svg-record-page.js'), await bundleSvgRecordPage())
  // the website runtimes that page names: the fly-through runtimes and the 3D model viewer, one
  // self-contained module each, which the HTML export writes into a site (src/resources.ts)
  const runtimes = join(dist, 'site-runtimes')
  rmSync(runtimes, { recursive: true, force: true })
  mkdirSync(runtimes, { recursive: true })
  const runtimeInputs = {}
  for (const [name, entry] of designPage.runtimes) {
    const runtime = await bundleSiteRuntime(entry)
    writeFileSync(join(runtimes, `${name}.js`), runtime.code)
    Object.assign(runtimeInputs, runtime.metafile.inputs)
  }
  // the Docs and Sheets editors for Word and Excel to PDF (src/exports/office.ts): their
  // page modules, chunks and the files they fetch by name in office-files/ (none of a file
  // dist/ already has, such as harfbuzz-subset.wasm)
  const office = await bundleOfficePages()
  const officeFiles = join(dist, 'office-files')
  rmSync(officeFiles, { recursive: true, force: true })
  mkdirSync(officeFiles, { recursive: true })
  // the single page scripts of the builds before the split
  for (const old of ['office-page-docs.js', 'office-page-sheets.js'])
    rmSync(join(dist, old), { force: true })
  for (const [name, file] of office.files) {
    const bytes = file.text !== undefined ? Buffer.from(file.text) : readFileSync(file.path)
    const own = join(dist, name)
    if (!(existsSync(own) && readFileSync(own).equals(bytes)))
      writeFileSync(join(officeFiles, name), bytes)
  }
  const officeInputs = office.metafile.inputs
  const ocrInputs = await bundleOcrWorker()
  writeFileSync(
    join(dist, 'THIRD-PARTY-LICENSES.txt'),
    thirdPartyLicenses({
      inputs: {
        ...metafile.inputs,
        ...page.metafile.inputs,
        ...designPage.metafile.inputs,
        ...runtimeInputs,
        ...officeInputs,
        ...ocrInputs,
        // harfbuzz-subset.wasm, copied beside the bundle
        [relative(here, join(repo, 'node_modules/harfbuzzjs/package.json'))]: {},
      },
    }),
  )
  // last, as bin/gladoffice takes it for the sign of a whole build; with the entry's own time, so
  // that a source changed while the rest was written is newer
  const meta = join(dist, 'build-meta.json')
  writeFileSync(meta, JSON.stringify(metafile))
  const { atime, mtime } = statSync(CLI_BUNDLE)
  utimesSync(meta, atime, mtime)
}

/**
 * tesseract.js's Node worker as one script in dist/ocr/ with one core beside it, the SIMD LSTM
 * build the app ships (src/resources.ts, ocrWorkerPath): the package's worker picks a core
 * at run time from node_modules, which the published package does not have.
 */
async function bundleOcrWorker() {
  const ocrRequire = createRequire(join(repo, 'packages/ocr/package.json'))
  const core = 'tesseract.js-core/tesseract-core-simd-lstm'
  const out = join(dist, 'ocr')
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  // the core finds its .wasm beside the script that holds it (emscripten's __dirname)
  cpSync(ocrRequire.resolve(`${core}.wasm`), join(out, 'tesseract-core-simd-lstm.wasm'))
  const { metafile } = await build({
    entryPoints: [ocrRequire.resolve('tesseract.js/src/worker-script/node/index.js')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    minify: true,
    legalComments: 'none',
    metafile: true,
    absWorkingDir: here,
    // Node has fetch; the fallback is never loaded
    external: ['node-fetch'],
    outfile: join(out, 'worker.cjs'),
    plugins: [
      {
        name: 'one-ocr-core',
        setup(b) {
          b.onLoad({ filter: /worker-script[\\/]node[\\/]getCore\.js$/ }, () => ({
            contents: `module.exports = async () => require(${JSON.stringify(core)})`,
            loader: 'js',
            resolveDir: dirname(ocrRequire.resolve('tesseract.js/package.json')),
          }))
        },
      },
    ],
  })
  return metafile.inputs
}

/** the file names the build before this one wrote (dist/build-meta.json), if any */
function previousOutputs() {
  try {
    const meta = JSON.parse(readFileSync(join(dist, 'build-meta.json'), 'utf8'))
    return Object.keys(meta.outputs).map((out) => basename(out))
  } catch {
    return []
  }
}

/**
 * The chunks of earlier builds to delete: not written by this build nor by the one before it,
 * and the single CommonJS bundle of the builds before the split. A checkout's dist/ is not
 * cleaned (bin/gladoffice may be running it, an MCP server for hours): the previous build's
 * chunks stay, so a server started on it still finds the chunks its loaded modules import
 * lazily; only a server older than two rebuilds answers restart_required.
 */
export function staleChunks(files, written, previous) {
  const keep = new Set([...written, ...previous])
  return files.filter(
    (name) =>
      name === 'gladoffice.cjs' ||
      (/^(chunk-[A-Z0-9]+|lazy-[a-z0-9-]+)\.mjs$/.test(name) && !keep.has(name)),
  )
}

/** The guide artifacts computed from the built catalogues and topics. */
function guideData() {
  const entry = pathToFileURL(CLI_BUNDLE).href
  const guide = pathToFileURL(join(dist, 'lazy-commands-guide-run.mjs')).href
  const generator = new URL('./guide-lexicon.mjs', import.meta.url).href
  const r = spawnSync(
    process.execPath,
    [
      '--experimental-strip-types',
      '--input-type=module',
      '-e',
      `const { computeTypedSchemas } = await import(${JSON.stringify(entry)});
       const { guideTermMatcher } = await import(${JSON.stringify(guide)});
       const { buildGuideLexicon } = await import(${JSON.stringify(generator)});
       const schemas = await computeTypedSchemas();
       const lexicon = await buildGuideLexicon(await guideTermMatcher());
       process.stdout.write(JSON.stringify({ schemas, lexicon }));`,
    ],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  )
  if (r.status !== 0) throw new Error(`computing the guide data failed:\n${r.stderr}`)
  return JSON.parse(r.stdout)
}

/**
 * Name, version, license and license text of every npm package the bundle contains. Inputs
 * outside esbuild's file namespace are left out: `(disabled):<path>` is a module a browser-field
 * `false` mapping replaced with an empty one (its code is not in the bundle), and
 * `<namespace>:<path>` is a plugin's virtual module. A one-letter prefix is a Windows drive.
 */
export function thirdPartyLicenses(metafile) {
  const dirs = new Map()
  const modules = Object.keys(metafile.inputs).filter(
    (input) => !/^(\([^)]*\)|[\w-]{2,}):/.test(input),
  )
  for (const input of modules) {
    const m = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(input)
    if (m) dirs.set(resolve(here, m[1]), undefined)
  }
  // the packages inside a prebuilt file (svgo's browser build), as the web notices find them
  for (const { directory, host } of carriedPackages(here, modules))
    if (!dirs.has(directory)) dirs.set(directory, host)
  // the reviewed licence texts a package does not ship itself, as the web build's notices
  // add them (tools/web-notices/README.md)
  const notices = join(repo, 'tools/web-notices')
  const reviewed = JSON.parse(readFileSync(join(notices, 'provenance.json'), 'utf8')).packages
  const sections = []
  for (const [dir, host] of [...dirs].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)/i.test(f))
    const texts = (reviewed[`${pkg.name}@${pkg.version}`] ?? []).map((r) =>
      readFileSync(join(notices, r.file), 'utf8').trim(),
    )
    if (file) texts.unshift(readFileSync(join(dir, file), 'utf8').trim())
    const text = texts.length ? texts.join('\n\n') : `License: ${pkg.license}`
    const inside = host ? ` inside ${host}` : ''
    sections.push(`${pkg.name}@${pkg.version} (${pkg.license ?? 'see text'})${inside}\n\n${text}`)
  }
  sections.push(ironcalcLicences(), ...wasmCrateLicences())
  return (
    'gladoffice bundles the following third-party packages.\n\n' +
    sections.join(`\n\n${'-'.repeat(72)}\n\n`) +
    '\n'
  )
}

/**
 * The modified IronCalc crates inside gladoffice_xlsx_wasm_bg.wasm, which every package ships
 * (assets()): NOTICE.md, Spreadsheet formula engine, points to their full licences. Both crates
 * carry the same two texts in packages/xlsx-wasm/vendor.
 */
function ironcalcLicences() {
  const vendor = join(repo, 'packages/xlsx-wasm/vendor')
  const version = (crate) =>
    /^version = "([^"]+)"/m.exec(readFileSync(join(vendor, crate, 'Cargo.toml'), 'utf8'))[1]
  const texts = ['LICENSE-MIT', 'LICENSE-Apache-2.0'].map((name) =>
    readFileSync(join(vendor, 'ironcalc_base', name), 'utf8').trim(),
  )
  return (
    `ironcalc@${version('ironcalc')} and ironcalc_base@${version('ironcalc_base')} (MIT OR Apache-2.0)\n\n` +
    'In gladoffice_xlsx_wasm_bg.wasm, modified by GladOffice ' +
    '(packages/xlsx-wasm/vendor/README.md in https://github.com/gladoffice/gladoffice).\n\n' +
    texts.join('\n\n')
  )
}

/**
 * Every other crate in gladoffice_xlsx_wasm_bg.wasm and trace.wasm (the vendored curve tracer
 * among them), and the Rust standard library, from the same locked wasm32 Cargo graphs the web
 * build's notices read (tools/gen-web-notices.mjs); IronCalc is listed above with its
 * modification note. A crate without its full licence text fails the build, as it fails the
 * web build's notices.
 */
function wasmCrateLicences() {
  const { components } = rustComponents(repo, [
    'packages/xlsx-wasm/rust/Cargo.toml',
    'packages/trace-wasm/rust/Cargo.toml',
  ])
  return components
    .filter((c) => !/^Rust\/WASM: ironcalc(_base)?@/.test(c.name))
    .map((c) => {
      requireLicense(c.name, c.texts)
      return (
        `${c.name} (${c.license})\n\n${c.description}${c.source ? `\nSource: ${c.source}` : ''}\n\n` +
        c.texts.map(({ file, text }) => `--- ${file} ---\n${text.trim()}`).join('\n\n')
      )
    })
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

/**
 * Runs `make`, and on its failure removes `entry`: bin/gladoffice rebuilds when the entry is
 * older than the sources, so a build that stopped after writing it would never run again
 * (docs/spec/agent-connector.md, Startup).
 */
export async function entryOnlyIfComplete(make, entry = CLI_BUNDLE) {
  try {
    await make()
  } catch (error) {
    rmSync(entry, { force: true })
    throw error
  }
}

// imported by tests, which only want the constants above
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  await entryOnlyIfComplete(bundle)
