// SPDX-License-Identifier: Apache-2.0
// The static distribution after the bundle (docs/spec/architecture.md, Build and hosting):
// editor-preload.json, the asset sites, pdf.js's data, the licenses, the service worker with
// the build version, gladoffice-build.json and the files written last.
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, relative, resolve, sep } from 'node:path'
import type { Plugin } from 'vite'
import type { OutputChunk } from 'rollup'
import { findSourceChunk } from './chunk-graph'
import { serviceWorkerSource } from './service-worker'
import { libraryFolder } from './template-site'
import { converterFolders } from './convert-files'
import { aacCode, modelCode, writeOfflinePlan } from './offline-plan'
import { chunksFor, walk } from './bundle-files'
import { compressedSizes, hashStandIns, sizedFile } from './compressed-sizes'
import {
  moduleProvenance,
  workerImportGraph,
  workerDynamicImports,
  workerModuleGraph,
  workerStaticImports,
} from './capture-worker-graph'
import { deadPreloadRules, editorPreload } from './editor-preload'
import { writeAssetSites, writeLastFiles } from './asset-sites'
import { writeLicenses } from './licenses-output'
import { tessdataFolder } from '../../pdf/vite.gladoffice'
import { cutoutFiles, denoiseShipped, ortFiles, speechFiles } from './heavy-files'
import { buildSource, type BuildSource } from '../../../tools/build-source.mjs'
import {
  feature3d,
  featureSvg,
  featureVideo,
  featureLiving,
  fontsUrls,
  imagesUrls,
  musicUrl,
  outDir,
  ownFonts,
  ownTemplates,
  repoRoot,
  sparse,
  templatesUrl,
} from './build-env'

/** a record with its keys in order: the worker builds finish in any order (a build must not depend on it) */
const byKey = <T>(record: Record<string, T>): Record<string, T> =>
  Object.fromEntries(Object.entries(record).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))

export function staticOutput(): Plugin {
  let initialAssets: string[] = []
  let runtimeAssets: string[] = []
  let homeAssets: string[] = []
  let lateShellAssets: string[] = []
  let moduleGraph: Record<string, string[]> = {}
  let editorAssets: Record<string, string[]> = {}
  let firstOpenAssets: Record<string, string[]> = {}
  let openingLists: string[] = []
  /** Remove Background's and Smart Upscale & Enhance's code, for the full offline download */
  let modelFiles: string[] = []
  let aacFiles: string[] = []
  let bundleWritten = false
  let source: BuildSource = { commit: null, clean: false }
  return {
    name: 'gladoffice-static-output',
    apply: 'build',
    // the tree before the build writes anything (tools/check-deploy.mjs reads it)
    buildStart() {
      source = buildSource(repoRoot)
    },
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
        const shelf = findSourceChunk(chunks, '/apps/web/src/components/TemplateShelf.svelte')
        if (!shelf) this.error('The lazy template shelf entry is missing.')
        // and the list of Home's recent sort (a LazySelect), so it opens offline after an update
        const select = findSourceChunk(chunks, '/packages/ui/src/svelte/Select.svelte')
        if (!select) this.error('The lazy Select list is missing.')
        homeAssets = [shelf, select]
          .flatMap((chunk) => [...chunksFor(bundle, chunk.fileName)])
          .filter((file) => /\.(?:js|css)$/.test(file))
        const playback = findSourceChunk(chunks, '/apps/web/src/components/TabPlaybackPanel.svelte')
        if (!playback) this.error("The tab's lazy playback popover is missing.")
        // the editors' toast host, loaded with an editor's first toast (lazy-part.svelte.ts):
        // an error that comes offline still shows (shell.md, One editor toast)
        const toast = findSourceChunk(chunks, '/packages/ui/src/svelte/ToastHost.svelte')
        if (!toast) this.error("The editors' lazy toast host is missing.")
        // the same-file lock, loaded with the session's first file: a file opened offline is
        // still locked against a second window (shell.md, Same file in several windows)
        const lock = findSourceChunk(chunks, '/apps/web/src/lib/workspace/file-lock.ts')
        if (!lock) this.error('The lazy same-file lock is missing.')
        // where a file its name does not place opens, with the legacy-text check it may load
        // (unknown-file.ts): an unknown file dropped offline still opens, as hex at the least;
        // the look at an .html or .zip for a composition (hyperframes.ts) is in the same chunk
        const unknown = findSourceChunk(chunks, '/apps/web/src/unknown-file.ts')
        const legacy = findSourceChunk(chunks, '/packages/platform/src/text-legacy.ts')
        if (!unknown || !legacy) this.error('The lazy unknown-file routing is missing.')
        // the worker's registration and takeover: a page whose release is gone from the server
        // still takes the newest worker over (architecture.md, Service worker)
        const updater = findSourceChunk(chunks, '/apps/web/src/service-worker.ts')
        if (!updater) this.error('The lazy service worker registration is missing.')
        // Version history, loaded by the session's first save: a first save offline keeps its
        // version too (version-history.md, Code and budgets)
        const versions = findSourceChunk(chunks, '/apps/web/src/versions/store.ts')
        if (!versions) this.error('The lazy Version history is missing.')
        // what every tab waits for beside its editor (tab-agent.ts), a template's conversion and
        // the words for a file that cannot open: an editor kept for offline use opens without
        // having been opened online in this release
        const agent = findSourceChunk(chunks, '/apps/web/src/tab-agent.ts')
        const template = findSourceChunk(chunks, '/apps/web/src/templates.ts')
        const openErrors = findSourceChunk(chunks, '/packages/ui/src/open-errors.ts')
        if (!agent || !template || !openErrors)
          this.error('The lazy code of an opening tab is missing.')
        lateShellAssets = [
          playback,
          toast,
          lock,
          unknown,
          legacy,
          updater,
          versions,
          agent,
          template,
          openErrors,
        ]
          .flatMap((chunk) => [...chunksFor(bundle, chunk.fileName)])
          .filter((file) => /\.(?:js|css)$/.test(file))
        moduleGraph = {
          ...byKey(workerModuleGraph),
          ...Object.fromEntries(
            chunks.map((chunk) => [
              chunk.fileName,
              Object.keys(chunk.modules).map(moduleProvenance),
            ]),
          ),
        }
        // each editor's files, editor-preload.json and each kind's opening list
        // (config/editor-preload.ts)
        const preload = editorPreload(bundle, chunks, initialAssets, this.error.bind(this))
        const dead = deadPreloadRules(
          [
            ...chunks.flatMap((chunk) => Object.keys(chunk.modules)),
            ...Object.values(workerModuleGraph)
              .flat()
              .map((id) => `/${id}`),
          ].map((id) => id.replaceAll('\\', '/')),
        )
        if (dead.length) this.error(`Preload rules that match no module:\n${dead.join('\n')}`)
        editorAssets = preload.editorAssets
        modelFiles = modelCode(bundle)
        aacFiles = aacCode(bundle, {
          modules: workerModuleGraph,
          imports: workerStaticImports,
          lazy: workerDynamicImports,
        })
        firstOpenAssets = preload.firstOpenAssets
        this.emitFile({
          type: 'asset',
          fileName: 'editor-preload.json',
          source: preload.source,
        })
        openingLists = Object.entries(preload.openingSources).map(([kind, source]) => {
          const fileName = `editor-opening/${kind}.json`
          this.emitFile({ type: 'asset', fileName, source })
          return fileName
        })
      },
    },
    writeBundle() {
      bundleWritten = true
    },
    async closeBundle() {
      if (!bundleWritten || !initialAssets.length) return
      writeAssetSites()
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
      await writeLicenses(moduleGraph)
      const styleSite = resolve(outDir, 'styles') + sep
      const files = walk(outDir).filter(
        (file) =>
          // the style site, merged in after this build (docs/spec/styles-site.md), is never
          // precached or hashed into the version
          !file.startsWith(styleSite) &&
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
          ...openingLists,
          ...initialAssets,
          // Fetching editor.html alone does not fetch its module script. Cache
          // the lightweight bootstrap too so prefetched editors can start offline.
          ...runtimeAssets,
          // Home may load the shelf before the first worker controls the page.
          ...homeAssets,
          // the tab's playback popover loads on first hover and the editors' toast host with
          // the first toast; precached, both show offline too (docs/spec/shell.md, Playback
          // control on the tab; One editor toast), and so do the same-file lock and the
          // unknown-file routing
          ...lateShellAssets,
        ]),
      ]
      const allAssets = files
        .map((file) => relative(outDir, file).replaceAll('\\', '/'))
        .filter((file) => !file.startsWith('.') && !file.endsWith('.map'))
      writeFileSync(
        resolve(outDir, 'sw.js'),
        serviceWorkerSource(
          hash,
          shellFiles,
          allAssets,
          templatesUrl ?? ownTemplates,
          fontsUrls ?? [ownFonts],
          // the music library's own origin shares the template cache with the picture sites
          [...(imagesUrls ?? []), ...(musicUrl ? [musicUrl] : [])],
          {
            converter: converterFolders(process.env.GLADOFFICE_CONVERT_DIR),
            ocr: tessdataFolder(),
            heavy: [cutoutFiles, ortFiles, speechFiles].map((files) => ({
              path: files.path,
              folder: files.folder(),
            })),
          },
          libraryFolder(resolve(repoRoot, 'packages/templates')),
        ),
      )
      // measured only: Cloudflare Pages compresses responses itself, and compressed copies
      // would double the deployed file count (config/compressed-sizes.ts)
      const standIns = hashStandIns(
        outDir,
        files.map((file) => relative(outDir, file)),
      )
      const sizes = (await compressedSizes(files.filter(sizedFile), undefined, standIns)).map(
        (entry) => ({
          ...entry,
          // the bundle's and the preload list's `/` on Windows too
          file: relative(outDir, entry.file).replaceAll('\\', '/'),
        }),
      )
      const initialJavaScript = sizes.filter(
        (entry) => initialAssets.includes(entry.file) && entry.file.endsWith('.js'),
      )
      const report = {
        license: 'SPDX-License-Identifier: Apache-2.0',
        version: hash,
        templateSite: templatesUrl ?? null,
        fontSite: fontsUrls?.[0] ?? null,
        fontSites: fontsUrls ?? null,
        pictureSites: imagesUrls ?? null,
        ...source,
        sparse,
        // tools/check-deploy.mjs refuses a build without it; a build with GLADOFFICE_MODELS_URL
        // (the desktop and mobile apps') leaves the model's pieces out (asset-sites.ts)
        denoise: denoiseShipped && !process.env.GLADOFFICE_MODELS_URL,
        feature3d,
        featureSvg,
        featureVideo,
        featureLiving,
        musicSite: musicUrl ?? null,
        initialJavaScript,
        initialJavaScriptBrotli: initialJavaScript.reduce(
          (total, entry) => total + entry.brotli,
          0,
        ),
        editors: editorAssets,
        firstOpen: firstOpenAssets,
        sizes,
        modules: moduleGraph,
        // the chunks each worker chunk loads (tools/check-web-build: a fly-through runtime loads none)
        workerImports: byKey(workerImportGraph),
      }
      writeFileSync(resolve(outDir, 'gladoffice-build.json'), JSON.stringify(report, null, 2))
      if (report.initialJavaScriptBrotli > 150 * 1024)
        throw new Error(
          `Initial JavaScript exceeds 150 KB Brotli: ${report.initialJavaScriptBrotli} bytes`,
        )
      console.log(
        `\nGladOffice shell: ${(report.initialJavaScriptBrotli / 1024).toFixed(1)} KB Brotli JS. Static output: ${outDir}`,
      )
      writeLastFiles()
      // What the installed web app keeps, light and full, for the Install dialog's sizes
      // and the full offline download (config/offline-plan.ts): written last, never precached.
      const plan = writeOfflinePlan(outDir, {
        light: [...shellFiles, ...Object.values(editorAssets).flat()],
        ocr: tessdataFolder(),
        cutout: cutoutFiles.folder(),
        ort: ortFiles.folder(),
        code: modelFiles,
        aac: aacFiles,
      })
      console.log(`Offline plan: light ${plan.light} bytes, full adds ${plan.files.length} files`)
    },
  }
}
