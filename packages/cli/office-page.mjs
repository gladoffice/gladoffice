// SPDX-License-Identifier: Apache-2.0
// Bundles the page modules of the CLI's Word and Excel to PDF (src/exports/office.ts,
// docs/spec/conversions.md, Word and Excel to PDF): one ES module per editor, its
// `mountEditor` with src/office-page.ts, split into chunks both editors share and chunks
// the editor imports only when it needs them, with the stylesheets they import injected.
// Every file, the modules and what the editor fetches by address (workers, WebAssembly,
// fonts), is listed in `files` and answered by the CLI at /asset/<name>. build.mjs writes
// them to dist/office-files/; a checkout running the sources bundles them in memory on
// first use (src/resources.ts).
import { build } from 'esbuild'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { noNode, rawText, svelte } from './design-page.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)
/** the metric-compatible faces Docs and Sheets draw (@gladoffice/ui/fonts/office.css) */
const UI_FONTS = dirname(require.resolve('@gladoffice/ui/fonts/Carlito-Regular.woff2'))

/** each editor's mount, as the app's editor runtime loads it (apps/web/src/editor-runtime.ts) */
const OFFICE_EDITORS = {
  docs: '@gladoffice/docs/src/web/index.ts',
  sheets: '@gladoffice/sheets/src/web/index.ts',
}

/** where the page asks for a module, a chunk or a file it fetches by address */
const ASSET = '/asset/'

/**
 * The page runs the editor in English: the other interface languages' dictionaries, which
 * the editors load on demand, are left out (Docs' shards, Univer's locale packs).
 */
const DOCS_SHARD = /[\\/]docs-core[\\/]src[\\/]i18n[\\/](ai|app|ribbon)[\\/][^\\/]+\.ts$/
const UNIVER_LOCALE = /[\\/]locales?[\\/][a-z][a-z](-[A-Za-z]+)?(\.js)?$/
/** an English dictionary, which stays (esbuild's filters take no lookahead) */
const ENGLISH = /[\\/]en(-[A-Za-z]+)?(\.js|\.ts)?$/
/** Univer's hyphenation patterns, one chunk per language; English is built in */
const HYPHENATION = /^\.\/[\w-]+\.js$/
const UNIVER_RENDER = /[\\/]@univerjs[\\/]engine-render[\\/]lib[\\/]es$/
/**
 * pdf.js: Docs' page pictures (Export images) only. The CLI rasterizes the PDF with PDFium
 * (formats/render.ts), so the page never asks for it.
 */
const PDFJS = /^pdfjs-dist\//
/**
 * What Docs and Sheets import only when a person picks Edit picture, Remove background or
 * Dictate, or an agent searches the picture and SVG libraries: the image editor with its workers, brushes
 * and papers, the cut-out dialog, speech to text and the two searches. The page has no person and no agent.
 * Pictures in a document are read and drawn by docx-engine and the editors, never by these.
 */
const PERSON_OR_AGENT =
  /^(@gladoffice\/(image-editor(\/picture-search-tool)?|svg\/asset-tools)|\.\/RemoveBackgroundDialog\.svelte|\.\/dictation-run)$/
/**
 * Docs' agent tool executors, which Docs loads with an agent's first tool call
 * (apps/docs/src/renderer/ai/agent-surface.ts): no agent runs on this page. Left in, their
 * chunk of its own made esbuild's split chunks run Docs' modules out of order, and the page
 * stopped at load ("reading 'extend'").
 */
const DOCS_AGENT_TOOLS = /^@gladoffice\/docs-core\/ai\/tools$/
/**
 * Docs' save serialization, which a save or recovery copy loads (document-lifecycle.svelte.ts):
 * the page only exports a PDF and never saves the document. Left in, its split point cost
 * about 4 KB of chunk seams (2026-12-13).
 */
const DOCS_SAVE = /^\.\/doc-bytes$/
/**
 * The .gladdoc and .gladsheet codecs, which Docs and Sheets load when they open or save one:
 * the CLI decodes a .gladdoc to docx and a .gladsheet to xlsx before the page opens it
 * (formats/gladdoc.ts, formats/gladsheet.ts). The image editor's .gladimage: no command opens
 * that editor on this page. Each editor's module and the names it exports.
 */
const GIT_FORMATS = {
  gladdoc: {
    dir: /[\\/]docs[\\/]src[\\/]web$/,
    names: ['gladdocToDocxBytes', 'docxToGladdocBytes'],
  },
  gladsheet: { dir: /[\\/]sheets[\\/]src[\\/]web$/, names: ['openGladsheet', 'encodeGladsheet'] },
  gladimage: {
    dir: /[\\/]image-editor[\\/]src[\\/]formats$/,
    names: [
      'gladImageEntries',
      'gladImageProfile',
      'packGladImage',
      'readGladImage',
      'unpackGladImage',
      'withKept',
    ],
  },
}
const GIT_FORMAT = /^\.\/(?:(gladdoc|gladsheet)-format|(gladimage))$/
/**
 * What Sheets runs in its engine worker besides the engine (apps/sheets/src/web/engine-tasks.ts):
 * the CSV open, the save plan and the Office compatibility repair. The page opens an xlsx and
 * exports its PDF, so its engine worker has only the tasks its opening asks for: the hash and
 * the part-name repair (part-case-task.ts) (docs/spec/conversions.md).
 */
const SHEETS_ENGINE_WORKER = /[\\/]sheets[\\/]src[\\/]web[\\/]engine\.worker\.ts$/

/**
 * The build-time feature switches (docs/spec/architecture.md, Feature switches), as the CLI
 * and the app define them: 3D and the Beta formats off unless set to on, SVG, Video and
 * Living Photo on unless set to off.
 */
export const FEATURE_DEFINES = {
  __GLADOFFICE_FEATURE_3D__: JSON.stringify(
    process.env.GLADOFFICE_FEATURE_3D === 'on' ? 'on' : 'off',
  ),
  __GLADOFFICE_FEATURE_SVG__: JSON.stringify(
    process.env.GLADOFFICE_FEATURE_SVG === 'off' ? 'off' : 'on',
  ),
  __GLADOFFICE_FEATURE_VIDEO__: JSON.stringify(
    process.env.GLADOFFICE_FEATURE_VIDEO === 'off' ? 'off' : 'on',
  ),
  __GLADOFFICE_FEATURE_BETA_FORMATS__: JSON.stringify(
    process.env.GLADOFFICE_FEATURE_BETA_FORMATS === 'on' ? 'on' : 'off',
  ),
  __GLADOFFICE_FEATURE_LIVING__: JSON.stringify(
    process.env.GLADOFFICE_FEATURE_LIVING === 'off' ? 'off' : 'on',
  ),
}

/**
 * Workers the export never starts, left out: the Markdown parser (Markdown paste and files;
 * markdown-docx/off-thread.ts runs its jobs on the page when the worker cannot load) and
 * Docs' .docx save build (the page never saves a .docx; docx-build-off-thread.ts builds on
 * the page when the worker cannot load).
 */
const UNSHIPPED_WORKER =
  /[\\/](markdown-docx[\\/]src[\\/]markup-worker|docs[\\/]src[\\/]renderer[\\/]docx-build\.worker)\.ts$/

/**
 * Docs' parse worker holds the whole Word engine a second time. Its address throws, so
 * parse-off-thread.ts parses on the page at once, as in a browser without workers.
 */
const PARSE_WORKER = /[\\/]docs[\\/]src[\\/]renderer[\\/]parse-worker\.ts$/

/**
 * The page expands each face list into a rule per slice at run time (office-script-faces.ts):
 * written out here, those rules would add about 400 KB to the office-page bundle.
 */
const SCRIPT_FACES = {
  'NotoSansCJKsc-Regular-subset.woff2': 'notosanssc',
  'NotoSerifCJKsc-Regular-subset.woff2': 'notoserifsc',
  'NotoSansArabic-Regular-subset.woff2': 'notosansarabic',
  'NotoNaskhArabic-Regular-subset.woff2': 'notonaskharabic',
}

/**
 * The glyphless face (324 bytes) Docs sizes its CJK lines with (docs-layout-fields.md, East
 * Asian line boxes): failing to load, it changed the height of lines already measured.
 */
const STRUT_FACE = /[\\/]GladOfficePUABlank\.woff2$/

/** the page module of `kind`'s editor, under ASSET (exports/office.ts) */
const officeEntry = (kind) => `office-page-${kind}.js`

function bundle(entry, files, format) {
  /**
   * Files a stylesheet names stay as named, except the metric-compatible faces the page
   * ships, which load from /asset/. A <style> resolves `./Carlito-Regular.woff2` against
   * the page's address: the face failed, the editor laid its text out in the system's sans
   * and the page picture, drawn in Carlito, no longer matched it (fills and borders a line
   * above their text).
   */
  const pageFonts = {
    name: 'page-fonts',
    setup(b) {
      b.onResolve({ filter: /\.(woff2?|ttf|png|svg|jpg|webp)$/ }, (args) => {
        let path
        try {
          path = args.path.startsWith('.')
            ? join(args.resolveDir, args.path)
            : require.resolve(args.path, { paths: [args.resolveDir] })
        } catch {
          return { path: args.path, external: true }
        }
        const hosted = SCRIPT_FACES[basename(path)]
        if (hosted) return { path: `/fonts/${hosted}/faces.json`, external: true }
        // a metric face: the PDF embeds its TrueType sibling, so the page ships it anyway
        const metric = dirname(path) === UI_FONTS && existsSync(path.replace(/\.woff2$/, '.ttf'))
        return { path: metric || STRUT_FACE.test(path) ? serve(path) : args.path, external: true }
      })
    },
  }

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
            plugins: [pageFonts],
          })
        ).outputFiles.find((f) => f.path.endsWith('.css')).text
      b.onResolve({ filter: /\?inline$/ }, async (args) => {
        const found = await b.resolve(args.path.replace(/\?inline$/, ''), {
          kind: args.kind,
          resolveDir: args.resolveDir,
        })
        return found.errors.length
          ? { errors: found.errors }
          : { path: found.path, namespace: 'css-inline' }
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
    // a TrueType face ships as its WOFF2 sibling, which the CLI unpacks when the page asks
    // for the .ttf (exports/office.ts): one copy of each face
    const woff2 = path.replace(/\.ttf$/, '.woff2')
    if (woff2 !== path && existsSync(woff2)) {
      serve(woff2)
      return ASSET + basename(path)
    }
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
        return found.errors.length
          ? { errors: found.errors }
          : { path: found.path, namespace: 'url' }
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
          // a worker left out: the page's fetch of it fails and its jobs run on the page
          if (UNSHIPPED_WORKER.test(path))
            return `new URL(${JSON.stringify(ASSET + 'none')}, location.href)`
          if (PARSE_WORKER.test(path)) return `new URL('none')`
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
          ? { path: 'none', namespace: 'english-only' }
          : undefined,
      )
      b.onResolve({ filter: HYPHENATION }, (args) =>
        args.kind === 'dynamic-import' &&
        UNIVER_RENDER.test(args.resolveDir) &&
        !/^\.\/en-/.test(args.path)
          ? { path: 'none', namespace: 'english-only' }
          : undefined,
      )
      b.onLoad({ filter: /.*/, namespace: 'english-only' }, () => ({
        contents: 'export default {}',
        loader: 'js',
      }))
    },
  }

  /** pdf.js, the image editor, the cut-out dialog, the library searches, Docs' agent tools, Docs' save serialization and the .gladdoc and .gladsheet codecs: modules that refuse, and no worker or core files; Sheets' engine worker without its save tasks */
  const noPdfjs = {
    name: 'no-pdfjs',
    setup(b) {
      b.onResolve({ filter: PDFJS }, (args) => ({ path: args.path, namespace: 'no-pdfjs' }))
      b.onResolve({ filter: PERSON_OR_AGENT }, (args) =>
        args.kind === 'dynamic-import'
          ? { path: args.path, namespace: 'person-or-agent' }
          : undefined,
      )
      b.onResolve({ filter: DOCS_AGENT_TOOLS }, (args) =>
        args.kind === 'dynamic-import' ? { path: 'tools', namespace: 'no-agent-tools' } : undefined,
      )
      b.onLoad({ filter: /.*/, namespace: 'no-agent-tools' }, () => ({
        contents: 'export function executeTool() { throw new Error("no agent runs on this page") }',
        loader: 'js',
      }))
      b.onResolve({ filter: DOCS_SAVE }, (args) =>
        args.kind === 'dynamic-import' && /[\\/]docs[\\/]src[\\/]renderer$/.test(args.resolveDir)
          ? { path: 'doc-bytes', namespace: 'no-docs-save' }
          : undefined,
      )
      b.onLoad({ filter: /.*/, namespace: 'no-docs-save' }, () => ({
        contents:
          'export function buildDocBytes() { throw new Error("this page never saves a document") }',
        loader: 'js',
      }))
      b.onResolve({ filter: GIT_FORMAT }, (args) => {
        const [, office, picture] = GIT_FORMAT.exec(args.path)
        const kind = office ?? picture
        return GIT_FORMATS[kind].dir.test(args.resolveDir)
          ? { path: kind, namespace: 'no-git-format' }
          : undefined
      })
      b.onLoad({ filter: /.*/, namespace: 'no-git-format' }, (args) => ({
        contents: [
          `const refuse = () => { throw new Error(".${args.path} is not read or written on this page") }`,
          ...GIT_FORMATS[args.path].names.map((name) => `export const ${name} = refuse`),
        ].join('\n'),
        loader: 'js',
      }))
      b.onResolve({ filter: /^\.\/engine-tasks$/ }, (args) =>
        SHEETS_ENGINE_WORKER.test(args.importer)
          ? { path: args.resolveDir, namespace: 'export-engine-tasks' }
          : undefined,
      )
      b.onLoad({ filter: /.*/, namespace: 'export-engine-tasks' }, (args) => ({
        contents:
          "import { contentDigest } from '@gladoffice/platform/content-digest'\nimport { partCaseTask } from './part-case-task'\nexport const sheetsTasks = { digest: (_context, bytes) => contentDigest(bytes), partCase: partCaseTask }",
        resolveDir: args.path,
        loader: 'js',
      }))
      // the import itself fails, with the module's name
      b.onLoad({ filter: /.*/, namespace: 'person-or-agent' }, (args) => ({
        contents: `throw new Error(${JSON.stringify(`${args.path} is not on this page: no person or agent works in it`)})`,
        loader: 'js',
      }))
      b.onLoad({ filter: /.*/, namespace: 'no-pdfjs' }, (args) => ({
        contents: args.path.endsWith('?url')
          ? 'export default ""'
          : 'throw new Error("page pictures are not made on this page")',
        loader: 'js',
      }))
    },
  }

  /** the generated page entries: `office-entry:<kind>` */
  const entries = {
    name: 'office-entry',
    setup(b) {
      b.onResolve({ filter: /^office-entry:/ }, (args) => ({
        path: args.path.slice('office-entry:'.length),
        namespace: 'office-entry',
      }))
      b.onLoad({ filter: /.*/, namespace: 'office-entry' }, (args) => ({
        contents: entry[args.path],
        resolveDir: here,
        loader: 'ts',
      }))
    },
  }

  const pages = typeof entry !== 'string'
  return build({
    ...(pages
      ? {
          entryPoints: Object.keys(entry).map((kind) => ({
            in: `office-entry:${kind}`,
            out: officeEntry(kind).replace(/\.js$/, ''),
          })),
          outdir: join(here, 'office-files'),
          splitting: true,
          chunkNames: 'office-chunk-[hash]',
        }
      : { entryPoints: [entry], outfile: join(here, 'office-worker.js') }),
    absWorkingDir: here,
    bundle: true,
    write: false,
    platform: 'browser',
    format,
    target: 'chrome120',
    minify: true,
    legalComments: 'none',
    // non-ASCII text as UTF-8, not \u escapes: module and worker scripts are always read as UTF-8
    charset: 'utf8',
    metafile: true,
    logLevel: 'error',
    conditions: ['svelte', 'browser'],
    // Vite-only: environment flags and icon sets; the fonts site is the CLI's /fonts/
    define: {
      'import.meta.glob': '__gladofficeNoGlob',
      'import.meta.env': JSON.stringify({ GLADOFFICE_FONTS_URL: '/fonts/' }),
      'import.meta.url': '__gladofficeBase',
      'process.env.NODE_ENV': '"production"',
      ...FEATURE_DEFINES,
    },
    banner: {
      js: "var __gladofficeNoGlob = () => ({}); var __gladofficeBase = 'file:///gladoffice/';",
    },
    loader: {
      '.woff': 'empty',
      '.woff2': 'empty',
      '.ttf': 'empty',
      '.png': 'empty',
      // the space stage's body maps (`?url`): the page draws the bodies without them
      '.webp': 'empty',
      '.svg': 'text',
    },
    plugins: [entries, noPdfjs, englishOnly, css, moduleUrls, url, rawText, svelte, noNode],
  }).then(({ outputFiles, metafile }) => ({
    code: outputFiles[0].text,
    outputs: outputFiles.map((f) => [basename(f.path), f.text]),
    metafile,
  }))
}

/**
 * The page modules of both editors (`office-page-docs.js`, `office-page-sheets.js`), their
 * chunks and the files they fetch by address: name → the file on disk (`path`) or bundled
 * text (`text`).
 * @returns {Promise<{ metafile: import('esbuild').Metafile, files: Map<string, { path?: string, text?: string, inputs?: object }> }>}
 */
export async function bundleOfficePages() {
  const files = new Map()
  // each editor's mount handed to the page side; generated here, so the CLI's typecheck
  // does not take in the editor's sources
  const contents = Object.fromEntries(
    Object.entries(OFFICE_EDITORS).map(([kind, mount]) => [
      kind,
      `import { mountEditor } from ${JSON.stringify(mount)}
import { installOfficeExport } from './src/office-page.ts'
installOfficeExport(mountEditor)`,
    ]),
  )
  // the PDF editor's HTML layout: Markdown, HTML and text to PDF (src/pdf-page.ts)
  contents.pdf = "import './src/pdf-page.ts'"
  const { outputs, metafile } = await bundle(contents, files, 'esm')
  for (const [name, text] of outputs) {
    if (files.has(name)) throw new Error(`two page files named ${name}`)
    files.set(name, { text })
  }
  for (const file of files.values()) Object.assign(metafile.inputs, file.inputs)
  return { metafile, files }
}
