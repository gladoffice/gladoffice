// SPDX-License-Identifier: Apache-2.0
// The web build and its dev and preview servers (docs/spec/architecture.md, Build and
// hosting). What this build is (paths, asset sites, switches, editor entries) is
// config/build-env.ts; each plugin is a module of its own under config/.
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { createRequire } from 'node:module'
import { resolve, dirname } from 'node:path'
import { defineConfig } from 'vite'
import { precomputedCjkRegex } from './config/cjk-regex'
import { noLanguageDetection } from './config/franc-min'
import { listPictures } from './config/permission-pictures'
import { hasMotionPreviews, templateSiteBase } from './config/template-site'
import { buildVersion } from './config/build-version'
import { newLinks } from './config/new-links'
import { localSites } from './config/local-sites'
import { DEFAULT_SITE_URL, siteLangs, sitePages } from './config/site-pages'
import { siteMeta } from './config/site-meta'
import { packedFiles } from './config/packed-files'
import { buildInputs } from './config/build-inputs'
import { engineSlices } from './config/engine-slices'
import { trimPreloads } from './config/preload-deps'
import { wholeImports } from './config/whole-imports'
import { sharedLibraryChunk } from './config/shared-library-chunk'
import { workspaceAliases } from './config/workspace-aliases'
import { ownLucideIcons } from './config/own-lucide-icons'
import { fluentIconsWithoutSizes } from './config/fluent-icons-without-sizes'
import { phosphorWeights } from './config/phosphor-weights'
import { mediabunnyWithoutNode } from './config/mediabunny-without-node'
import { svelteInWorkers } from './config/svelte-in-workers'
import { dracoGltfOnly } from './config/draco-gltf-only'
import { webBoundary } from './config/web-boundary'
import { captureWorkerGraph } from './config/capture-worker-graph'
import { selfContainedWorkers, FLY_THROUGH_RUNTIMES } from './config/self-contained-workers'
import { workerBuildsInTurn } from './config/worker-builds-in-turn'
import { workerEntryAlone } from './config/worker-entry-alone'
import { retireServiceWorkerInDev } from './config/retire-service-worker-in-dev'
import { productionPreviewHeaders } from './config/production-preview-headers'
import { relativeHeadHash } from './config/svelte-head-hash'
import { staticOutput } from './config/static-output'
import { afterBuild } from './config/after-build'
import { DESKTOP_APP_ORIGINS, contentSite, productionAppOrigins } from './config/usercontent'
import { devContentPages, usercontentSite } from './config/usercontent-site'
import { cloudStorage, cloudStorageSetup } from './config/cloud-storage'
import { openPage } from './config/open-page'
import {
  appRoot,
  feature3d,
  featureSvg,
  featureVideo,
  featureLiving,
  featureOpenUrl,
  fontsUrls,
  cardPictures,
  imagesUrls,
  musicUrl,
  outDir,
  ownFonts,
  ownTemplates,
  repoRoot,
  sparse,
  styleData,
  svgLibrary,
  templatesUrl,
} from './config/build-env'
import { svgLibraryCount, svgLibraryMotions, svgLibraryPacks } from './config/music-library'
// Template text translation shards, zh-TW generated (docs/spec/template-semantics.md)
import { translationsPlugin } from '../../packages/templates/scripts/build-translations.mjs'
// The PDF editor brings its own engine resolution and OCR language files.
import { gladofficePdf, pdfResolve } from '../pdf/vite.gladoffice'
import { TESSDATA_FOLDER } from '../../packages/ocr/src/tessdata'
import {
  aiFillShipped,
  colorizeShipped,
  cutoutFiles,
  denoiseShipped,
  heavyFilesDev,
  ortFiles,
  speechFiles,
  translateShipped,
} from './config/heavy-files'

const require = createRequire(import.meta.url)
// a dynamic import's preload list without what its importer already loaded (config/preload-deps.ts)
const preloads = trimPreloads()

// the production site, whose origin the content site's pages accept (config/usercontent.ts)
const siteUrl = templateSiteBase(process.env.GLADOFFICE_SITE_URL ?? DEFAULT_SITE_URL)

const cloud = cloudStorageSetup(process.env, siteUrl)

export default defineConfig(({ command }) => ({
  root: appRoot,
  base: './',
  publicDir: resolve(appRoot, 'public'),
  plugins: [
    // the template pictures and hosted fonts come from release packs: fail before bundling
    packedFiles(repoRoot, sparse),
    // and the generated WASM (bun run build:wasm): a file `new URL` cannot find fails the build
    buildInputs(),
    // the style, Help and docs sites from dist-styles/, dist-help/ and dist-docs/ on the paths a deploy
    // routes to their Workers (docs/spec/styles-site.md, Local review)
    localSites(repoRoot),
    translationsPlugin(),
    svelte(),
    svelteInWorkers(),
    // the build does not depend on its folder (docs/spec/quality.md, Budgets; svelte.config.js)
    relativeHeadHash(repoRoot),
    ...gladofficePdf(),
    heavyFilesDev(),
    mediabunnyWithoutNode(),
    dracoGltfOnly(),
    ownLucideIcons(),
    fluentIconsWithoutSizes(),
    phosphorWeights(),
    webBoundary(),
    precomputedCjkRegex(),
    noLanguageDetection(),
    listPictures,
    // the Word parser stays out of Docs' first open (config/engine-slices.ts)
    engineSlices(),
    // /new/<type> to the app's hash route (docs/spec/shell.md, New links)
    newLinks(),
    // Static site pages (docs/spec/site-pages.md)
    sitePages({
      version: buildVersion(repoRoot),
      siteUrl,
    }),
    // the content origin's pages: dist-usercontent/, and a local server on the port + 10
    usercontentSite(resolve(repoRoot, 'dist-usercontent'), siteUrl),
    // before staticOutput, which lists what is in dist
    cloudStorage(outDir, resolve(repoRoot, 'dist-drive'), cloud),
    openPage(outDir, !process.env.GLADOFFICE_MODELS_URL, featureOpenUrl),
    // JSON-LD, sitemap.xml and the .glad JSON Schema (docs/spec/architecture.md, Site metadata)
    siteMeta({
      siteUrl: templateSiteBase(process.env.GLADOFFICE_SITE_URL ?? DEFAULT_SITE_URL),
    }),
    afterBuild(staticOutput()),
    productionPreviewHeaders(),
    retireServiceWorkerInDev(),
    styleData,
    preloads.plugin,
    wholeImports(),
  ],
  resolve: {
    alias: [
      ...workspaceAliases(),
      // WaveDrom's renderer alone: its package root also bundles an eval-based parser
      {
        find: 'wavedrom/render-any',
        replacement: resolve(dirname(require.resolve('wavedrom')), 'render-any.js'),
      },
    ],
    conditions: ['browser', 'module', 'import', 'default', 'development|production'],
  },
  define: {
    // the content origin (docs/spec/architecture.md, Outside content): its address when the
    // build names one (else usercontent.<site> or, locally, the port + 10) and its page files
    'import.meta.env.GLADOFFICE_USERCONTENT_URL': JSON.stringify(
      process.env.GLADOFFICE_USERCONTENT_URL ?? '',
    ),
    'import.meta.env.GLADOFFICE_USERCONTENT_PAGES': JSON.stringify(
      JSON.stringify(
        command === 'build'
          ? contentSite([...productionAppOrigins(siteUrl), ...DESKTOP_APP_ORIGINS]).pages
          : devContentPages(),
      ),
    ),
    'import.meta.env.GLADOFFICE_TEMPLATES_URL': JSON.stringify(
      templatesUrl ?? (command === 'build' ? ownTemplates : ''),
    ),
    // the video templates' posters and clips are there (the motion pack); empty: none asked for
    'import.meta.env.GLADOFFICE_MOTION': JSON.stringify(
      hasMotionPreviews(resolve(repoRoot, 'packages/templates')) ? 'on' : '',
    ),
    // the picture sites, comma-separated; empty: the pictures are with the template files
    'import.meta.env.GLADOFFICE_IMAGES_URL': JSON.stringify(imagesUrls?.join(',') ?? ''),
    // Home's card pictures (docs/spec/architecture.md, Card pictures); empty: the full ones
    'import.meta.env.GLADOFFICE_CARD_PICTURES': JSON.stringify(
      command === 'build' ? cardPictures : '',
    ),
    // the music library's own origin; empty: it is with the template files
    'import.meta.env.GLADOFFICE_MUSIC_URL': JSON.stringify(musicUrl ?? ''),
    // the font sites, comma-separated; a build without them serves its own fonts/ folder
    'import.meta.env.GLADOFFICE_FONTS_URL': JSON.stringify(
      fontsUrls?.join(',') ?? (command === 'build' ? ownFonts : ''),
    ),
    // the 3D editor's switch (docs/spec/architecture.md, Feature switches)
    __GLADOFFICE_FEATURE_3D__: JSON.stringify(feature3d ? 'on' : 'off'),
    __GLADOFFICE_FEATURE_SVG__: JSON.stringify(featureSvg ? 'on' : 'off'),
    __GLADOFFICE_FEATURE_VIDEO__: JSON.stringify(featureVideo ? 'on' : 'off'),
    // the CLI's switch, defined so the constant exists; the app does not read it
    __GLADOFFICE_FEATURE_BETA_FORMATS__: JSON.stringify(
      process.env.GLADOFFICE_FEATURE_BETA_FORMATS === 'on' ? 'on' : 'off',
    ),
    __GLADOFFICE_FEATURE_LIVING__: JSON.stringify(featureLiving ? 'on' : 'off'),
    // 'off' without the translate pack: Translate document then needs a provider
    __GLADOFFICE_TRANSLATE__: JSON.stringify(translateShipped ? 'on' : 'off'),
    // Google Drive, null without a client id (docs/spec/cloud-storage.md, 1)
    __GLADOFFICE_CLOUD_STORAGE__: JSON.stringify(cloud?.app ?? null),
    'import.meta.env.GLADOFFICE_VERSION': JSON.stringify(buildVersion(repoRoot)),
    // the OCR language files' content-named folder: its pinned name, not one computed from the
    // files, since `vite preview` in the browser jobs loads this config without the pdf pack
    'import.meta.env.GLADOFFICE_TESSDATA': JSON.stringify(TESSDATA_FOLDER),
    // the heavy files' folders (config/heavy-files.ts): Remove Background's model, the one
    // onnxruntime-web runtime and speech's files ('' when the build ships none)
    'import.meta.env.GLADOFFICE_CUTOUT': JSON.stringify(cutoutFiles.folder()),
    'import.meta.env.GLADOFFICE_ORT': JSON.stringify(ortFiles.folder()),
    'import.meta.env.GLADOFFICE_TTS': JSON.stringify(speechFiles.folder()),
    // our own site in the desktop and mobile apps' build (apps/desktop/scripts/app-web.mjs):
    // the models they do not carry load from its folder (@gladoffice/cutout/folder, APP_DOWNLOADS)
    'import.meta.env.GLADOFFICE_MODELS_URL': JSON.stringify(
      process.env.GLADOFFICE_MODELS_URL ?? '',
    ),
    // 'off' when the build has no AI fill model (the inpaint pack): the AI option stays hidden
    'import.meta.env.GLADOFFICE_AI_FILL': JSON.stringify(aiFillShipped ? 'on' : 'off'),
    // 'off' when the build has no Colorize model (the colorize pack): the row stays hidden
    'import.meta.env.GLADOFFICE_COLORIZE': JSON.stringify(colorizeShipped ? 'on' : 'off'),
    // 'off' when the build has no Smart Denoise model (the denoise pack): its row stays hidden
    'import.meta.env.GLADOFFICE_DENOISE': JSON.stringify(denoiseShipped ? 'on' : 'off'),
    'import.meta.env.GLADOFFICE_SITE_LANGS': JSON.stringify(siteLangs()),
    // the SVG asset library's size, for Home's SVG Vector count (svg-editor.md, SVG assets)
    'import.meta.env.GLADOFFICE_SVG_LIBRARY_COUNT': JSON.stringify(svgLibraryCount(svgLibrary)),
    // each library bundle's pack, recorded on an inserted asset (svg-asset-library.md, 13)
    'import.meta.env.GLADOFFICE_SVG_LIBRARY_PACKS': JSON.stringify(
      JSON.stringify(svgLibraryPacks(repoRoot)),
    ),
    // the assets with motions of their own, for the Motion menu (svg-asset-library.md, 10)
    'import.meta.env.GLADOFFICE_SVG_LIBRARY_MOTIONS': JSON.stringify(
      JSON.stringify(svgLibraryMotions(svgLibrary)),
    ),
  },
  esbuild: {
    jsx: 'automatic',
    // Rollup keeps every file's source map to the end of a build, which writes none
    // (docs/spec/architecture.md, Build memory)
    ...(command === 'build' ? { sourcemap: false } : {}),
  },
  optimizeDeps: {
    include: ['buffer'],
    // three's decoder loaders and the AVIF encoder find their files by `new URL(…, import.meta.url)`,
    // which pre-bundling would point into .vite/deps
    exclude: [
      '@jsquash/avif',
      'three/examples/jsm/loaders/DRACOLoader.js',
      'three/examples/jsm/loaders/KTX2Loader.js',
    ],
  },
  worker: {
    format: 'es',
    plugins: () => [
      workerBuildsInTurn(),
      pdfResolve(),
      mediabunnyWithoutNode(),
      webBoundary(),
      // the fly-through runtimes of exported decks and websites are one file each
      selfContainedWorkers(FLY_THROUGH_RUNTIMES),
      // after selfContainedWorkers: it reads the output options that plugin returns
      workerEntryAlone(),
      captureWorkerGraph(),
    ],
  },
  build: {
    outDir,
    emptyOutDir: true,
    target: ['es2022', 'chrome120', 'firefox120', 'safari17'],
    assetsInlineLimit: 0,
    // Vite's own size table gzips every chunk and asset at once as the files are written
    // (0.4 GB more resident at that moment); config/static-output.ts measures the sizes it needs
    reportCompressedSize: false,
    sourcemap: false,
    manifest: true,
    modulePreload: { resolveDependencies: preloads.resolveDependencies },
    rollupOptions: {
      input: {
        home: resolve(appRoot, 'index.html'),
        editor: resolve(appRoot, 'editor.html'),
      },
      output: {
        // A library split into dozens of tiny shared chunks costs a request each (docs/spec/
        // quality.md, Budgets: requests per first open): Svelte's client runtime is one
        // chunk, loaded once by whatever needs it; so is three.js.
        manualChunks: sharedLibraryChunk,
        // only the modules named there: a named chunk would otherwise take in everything
        // its modules import (the File menu the shell's i18n and platform code)
        onlyExplicitManualChunks: true,
        // Rollup would repeat in every lazy chunk each file its own imports bring along, so that
        // the browser asks for them early; Vite's preload lists name them already
        // (docs/spec/quality.md, Budgets)
        hoistTransitiveImports: false,
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
    fs: { allow: [repoRoot] },
    watch: {
      // Library data stays available to imports and /@fs/ requests without HMR.
      ignored: [
        '**/packages/templates/{templates,assets,translations,generated}/**',
        '**/packages/music-library/{library,classical,translations}/**',
        '**/packages/fonts/hosted/**',
        '**/dist{,-*}/**',
      ],
    },
  },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
}))
