// SPDX-License-Identifier: Apache-2.0
// Dead-code check (`bun run check:dead-code`, docs/spec/quality.md → Code).
// Entry points knip cannot find on its own are declared here, each with the reason.
//
// package.json runs knip with `--tsConfig knip-reads-no-tsconfig.json`, a file that does not
// exist, so knip reads no workspace's tsconfig.json. Each tsconfig with `paths` would cost knip
// a TypeScript program of its own (19 programs, 7.4 GB peak); without them all workspaces
// share one (3.6 GB, inside Node's default heap). The only alias the imports need is
// `@/*` (apps/pdf, e2e), declared below as knip `paths`; workspace packages resolve through
// node_modules as in the build. Ambient `.d.ts` files, which tsc found through the tsconfig
// `include`, are ignored below.
import type { KnipConfig } from 'knip'

// Engine packages are upstream code (AGENTS.md): they are analysed so that their
// imports count, but their own findings are not reported or cleaned.
const ENGINES = [
  'docx-engine',
  'pptx-engine',
  'pptx-render',
  'pptx-ops',
  'xlsx-gateway',
  'xlsx-wasm',
  'pdf2docx',
  'html2docx',
  'file-parse',
  'font-metrics',
  'zip-gate',
]

// Svelte markup may load components lazily (`{#await import('./X.svelte')}`), which
// the default Svelte compiler does not see: keep the scripts and add those imports.
function svelte(text: string): string {
  // An instance script's exports are the component's API (bind:this), not module exports.
  const scripts = [...text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].map(
    ([, attrs, code]) =>
      /\bmodule\b/.test(attrs)
        ? code
        : code.replace(/\bexport\s+(?=(?:async\s+)?function|const|let|class)/g, ''),
  )
  // with the member a `.then((m) => m.name(…))` right after it reads (a lazy adapter)
  const lazy = [
    ...text.matchAll(
      /import\(\s*(['"])([^'"]+)\1\s*\)(?:\s*\.then\(\s*\(?(\w+)\)?\s*=>\s*\3\.(\w+))?/g,
    ),
  ].map((m) =>
    m[4] ? `import('${m[2]}').then((${m[3]}) => ${m[3]}.${m[4]})` : `import('${m[2]}')`,
  )
  // `{#await chunk then m}` or `{#await import('./x') then m}` … `m.Picker`: the members
  // the markup reads from a lazy module.
  const markup = text.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/g, '')
  const awaited = [
    ...markup.matchAll(/\{#await\s+([\w.]+|import\(\s*(['"])[^'"]+\2\s*\))\s+then\s+(\w+)\s*\}/g),
  ].map(([, promise, , name]) => {
    const members = new Set(
      [...markup.matchAll(new RegExp(`\\b${name}\\.(\\w+)`, 'g'))].map((m) => m[1]),
    )
    return `${promise}.then((${name}) => [${[...members].map((m) => `${name}.${m}`).join(', ')}])`
  })
  return [...scripts, ...lazy, ...awaited].join(';\n')
}

const engineWorkspaces = Object.fromEntries(
  ENGINES.map((name) => [`packages/${name}`, { ignore: ['**'], ignoreDependencies: ['.*'] }]),
)

const config: KnipConfig = {
  compilers: { svelte },
  workspaces: {
    '.': {
      entry: [
        // Run by hand, by CI or by package.json scripts of other workspaces.
        'tools/*.mjs',
        'tools/*/*.mjs',
        // the speech G2P data builders (tools/tts/zh, tools/tts/en)
        'tools/tts/*/{build,traditional}.mjs',
        // the speech model's WebAssembly check, run by hand (tools/tts/model/README.md)
        'tools/tts/model/web/run.mjs',
        'tools/**/tests/*.test.mjs',
        'e2e/web/**/*.spec.ts',
        'e2e/styles-site/*.{spec,config}.ts',
        'e2e/desktop/*.{spec,config}.ts',
        // the UI sweep (docs/testing/ui-sweep.md): its config names the teardown as a string
        'e2e/sweep/{sweep.spec,playwright.config,teardown}.ts',
        // the overflow walk (docs/testing/overflow.md): its own config, and two Bun scripts
        'e2e/web/{overflow.*.walk,overflow.config,overflow-dump,overflow-report}.ts',
        // the accessibility scan, a manual release check (docs/spec/accessibility.md)
        'e2e/a11y/{scan.spec,playwright.config,sites.spec,sites.config}.ts',
        // Loaded by e2e specs as a separate Node process.
        'e2e/web/fixtures/*.mjs',
        // Run as a separate Bun process (e2e specs via execFileSync, e.g. scripts/moving-cube.ts;
        // tools/hyperframes-fidelity/run.mjs).
        'e2e/web/scripts/*.ts',
        // The HyperFrames fidelity harness's page and its Vite config (run.mjs builds them).
        'tools/hyperframes-fidelity/{page,vite.config}.ts',
        // the Dot template import's Bun children (tools/dot-templates/lib/gates.mjs runs them by path)
        'tools/dot-templates/lib/{critic,pictures}.ts',
        // the round-trip harness's workers: run.mjs names them to Vitest (tools/roundtrip/README.md)
        'tools/roundtrip/workers/{tests/*.worker.test.ts,vitest.config.mjs}',
        // the hum to score script, run by hand (docs/spec/music/hum.md, Script)
        'tools/hum-transcribe.ts',
        // the font finder's descriptors and its measurement, run by hand (docs/spec/fonts.md)
        'tools/font-shapes/{make,measure}.ts',
        // fixture generators, run by hand (e2e/fixtures/conversion-matrix/README.md)
        'e2e/fixtures/conversion-matrix/make/*.ts',
        'e2e/web/fixtures/exif/make.mjs',
      ],
      project: ['tools/**/*.{mjs,ts}', 'e2e/**/*.{ts,mjs}', '*.{ts,mjs}'],
      // e2e/web/tsconfig.json's alias (the workspaces' tsconfig files are not read: see below)
      paths: { '@/*': ['apps/pdf/src/*'] },
      // e2e/a11y/scan.spec.ts reads axe-core's script by path and injects it into the page;
      // tools/sheets-fidelity/univer-editor.mjs bundles apps/sheets's own Univer packages, which
      // resolve through the hoisted node_modules (declaring them at the root moves other hoists);
      // e2e/web/long-session/image.ts makes a PSD with the image editor's own ag-psd, and
      // tools/font-shapes/measure.ts reads its pictures with the web app's sharp, both hoisted too
      ignoreDependencies: [
        'axe-core',
        'ag-psd',
        'sharp',
        '@univerjs/core',
        '@univerjs/sheets',
        '@univerjs/sheets-numfmt',
      ],
    },
    'apps/desktop': {
      // the Electron bundles' entries, bundled by electron/build.mjs
      entry: ['electron/{main,preload,quickbar-preload,compute,offline-worker}.ts'],
      // run as `bunx tauri` for the mobile app's build
      // (apps/mobile/src-tauri, docs/spec/mobile.md, Building)
      ignoreDependencies: ['@tauri-apps/cli'],
    },
    'apps/docs': {
      // Mounted by the web shell through import.meta.glob (apps/web/src/editor-runtime.ts).
      // svelte.config.mjs: read by the Svelte Vite plugin and svelte-check.
      entry: ['src/web/index.ts', 'scripts/*.ts', 'svelte.config.mjs'],
    },
    'apps/sheets': {
      entry: ['src/web/index.ts', 'scripts/*.ts', 'svelte.config.mjs'],
    },
    'apps/pdf': {
      entry: [
        'src/web/index.ts',
        // Imported by apps/web/vite.config.ts, which knip reads as a config only.
        'vite.gladoffice.ts',
        // Browser stand-ins for node:zlib and font-metrics, swapped in by vite.gladoffice.ts.
        'src/engine/convert/browser/*.ts',
        // Hand-run check of the print HTML (usage in the file).
        'tests/*.browser-check.mjs',
      ],
      // tsconfig.json's alias (the workspaces' tsconfig files are not read: see below)
      paths: { '@/*': ['src/*'] },
    },
    'apps/extension': {
      // Bundled by scripts/build.ts; the manifest names the outputs.
      entry: ['src/main-background.ts', 'src/main-content.ts', 'src/popup.ts', 'src/options.ts'],
    },
    // the style site (docs/spec/styles-site.md): Astro pages and endpoints, its build scripts
    'apps/styles-site': {
      // and the Help site's and the developer docs' (docs/spec/help-site.md, docs-site.md: each
      // its own Astro config and pages)
      entry: [
        'scripts/*.{mjs,ts}',
        'src/pages/**/*.{astro,ts}',
        'src/help/pages/**/*.{astro,ts}',
        'astro.help.config.mjs',
        'src/docs/pages/**/*.{astro,ts}',
        'astro.docs.config.mjs',
        'tests/*.test.ts',
      ],
      project: ['src/**/*.{ts,mjs,astro,svelte}', 'scripts/**/*.{ts,mjs}', 'tests/**/*.ts'],
    },
    'apps/web': {
      entry: [
        // the content origin's html2docx page script, bundled by config/html2docx-extractor.ts.
        'src/html2docx-page.ts',
        // quickbar.html's own script (the desktop app's quick bar window).
        'src/quickbar/main.ts',
        // Bundled by config/cloud-storage.ts.
        'src/cloud/pages/*.main.ts',
        // Bundled by config/open-page.ts, with every language.
        'src/open-api/page/page.ts',
        'src/open-api/locales/*.ts',
        // Read with readFileSync and inlined into the static site pages.
        'site/*.js',
      ],
      // tests/franc-min.test.ts reads the files of apps/sheets's own Univer, which is hoisted
      ignoreDependencies: ['@univerjs/engine-render'],
    },
    'packages/ai-web': {
      entry: [
        // Loaded with template-literal imports (`./locales/${lang}.ts`).
        'src/*-locales/*.ts',
        'src/locales/*.ts',
        // Compile-time test: tsc checks it (tests are in tsconfig's include).
        'tests/*.typecheck.ts',
        // Real-browser tests (tests/browser/README.md).
        'tests/browser/*.ts',
      ],
    },
    'packages/platform': {
      // Real-browser tests (`bun run test:browser`).
      entry: ['tests/browser/*.ts'],
    },
    'packages/artboard': {
      entry: [
        // Render harness (dev/render.html) used by e2e and the template tools.
        'dev/src/*.ts',
        // Generators run by hand (usage in each file).
        'tools/*.mjs',
        // the reading-order scorer, run by hand with Bun (docs/spec/ai.md, Reading order)
        'tools/reading-order-score.ts',
        // the exported pages' light field runtime, bundled by path into runtime.gen.js by
        // tools/build-lightfield-runtime.mjs (docs/spec/editors/design-objects.md, Light fields)
        'src/lightfield/runtime.ts',
        // and their code runtime, bundled into site.gen.js by tools/build-code-site-runtime.mjs
        'src/code/site.ts',
      ],
      // src/icons/phosphor reads its SVG files by path, with import.meta.glob
      ignoreDependencies: ['@phosphor-icons/core'],
    },
    'packages/cutout': {
      entry: [
        // Loaded with import.meta.glob (src/i18n.ts) and new Worker(new URL(…)) (src/client.ts).
        'src/locales/*.ts',
        'src/worker.ts',
        // canvas stand-ins, imported by relative path by the Docs, PDF and Sheets tests
        'tests/canvas.ts',
      ],
    },
    'packages/heavy-files': {
      // the build's folders and dev plugin, imported by path by apps/web/config/heavy-files.ts
      entry: ['files.ts'],
    },
    'packages/tts': {
      // started with new Worker(new URL(…)) by src/client.ts
      entry: ['src/worker.ts'],
    },
    'packages/stt': {
      // started with new Worker(new URL(…)) by src/client.ts
      entry: ['src/worker.ts'],
    },
    'packages/translate': {
      // started with new Worker(new URL(…)) by src/client.ts
      entry: ['src/worker.ts'],
    },
    'packages/tts-ui': {
      // Loaded with import.meta.glob (src/i18n.ts).
      entry: ['src/locales/*.ts'],
    },
    'packages/cli': {
      entry: [
        // The bundle's entry: bin/gladoffice calls its main, build.mjs its computeTypedSchemas.
        'src/cli.ts',
        // Bundled by design-page.mjs and diagram-page.mjs into the CLI's browser pages.
        'src/design-page.ts',
        'src/diagram-page.ts',
        // Bundled by office-page.mjs with the Docs and Sheets editors' mounts.
        'src/office-page.ts',
      ],
    },
    // Hand-run analysis, data and authoring tools, each documented in its spec or README.
    'packages/music-core': { entry: ['scripts/**/*.ts', 'tools/**/*.ts'] },
    'packages/music-library': { entry: ['scripts/*.ts'] },
    // the Word corpus sweep (docs/spec/gladdoc.md, Acceptance)
    'packages/gladdoc': { entry: ['tools/*.ts'] },
    // the Excel corpus sweep (docs/spec/gladsheet.md, Acceptance)
    'packages/gladsheet': { entry: ['tools/*.ts'] },
    // The DjVu fixture generator (run by hand with DjVuLibre's tools; docs/spec/viewers.md, DjVu).
    'packages/djvu': { entry: ['tools/make-fixtures.ts'] },
    // the render harness (dev/render.html, docs/spec/scene3d.md, Rendering) and the
    // compressed fixtures' generator (tests/fixtures/make-compressed.mjs), run by hand
    'packages/scene3d-core': { entry: ['dev/*.ts', 'tests/fixtures/*.mjs'] },
    // docs/spec/fonts.md, Bundled metric-compatible faces
    'packages/fonts': { entry: ['tools/*.mjs'] },
    'packages/stylepick': { entry: ['tools/**/*.ts'] },
    // the generators of the places and holidays (docs/spec/tools.md), run by hand
    'packages/tools-core': { entry: ['tools/*.mjs'] },
    // docs/spec/image-editor.md, Content-aware fill: the fill's quality bench; Brush engine:
    // the brush media generator (package.json `brush-media`)
    'packages/image-editor': { entry: ['bench/*.ts', 'scripts/*.ts'] },
    'packages/templates': {
      entry: ['scripts/*.mjs', 'tools/**/*.{mjs,ts}'],
      // The validator and the tools read packages/fonts/hosted by file path, not by import;
      // the dependency keeps that link visible (and tools/test-affected.mjs runs the template
      // tests when the fonts change).
      ignoreDependencies: ['@gladoffice/fonts'],
    },
    ...engineWorkspaces,
  },
  // such an export is no dead code; knip 6 sees through import() and would name some 200 of them
  ignoreExportsUsedInFile: true,
  // system programs a tool or a test starts (ffmpeg, xmllint, …): no package brings them
  ignoreIssues: {
    '**/*.{ts,mjs}': ['binaries'],
    // the module hands itself over as `api`, whose members the editor reads
    'packages/image-editor/src/pixel/mode.ts': ['exports'],
  },
  // scripts started as `bun tools/x.ts` with their package as the working folder
  ignoreUnresolved: [/^(apps\/extension\/)?(scripts|tools)\/.+\.ts$/],
  ignore: [
    // Type declarations for sibling .mjs files; tsc picks them up by name.
    '**/*.d.mts',
    // Ambient declarations (`declare module`, globals): tsc reads them through tsconfig `include`.
    '**/*.d.ts',
    // Stylesheets read as files: copied by the extension build; imported by
    // packages/artboard/src/styles.css and read raw by packages/cli/src/design-page.ts.
    'apps/extension/src/{popup,options}.css',
    'packages/artboard/src/{editor,theme,reset}.css',
    // Read by apps/web/config/site-pages.ts and imported by the style site's Astro layouts.
    'apps/web/site/{chrome,site}.css',
    // foliate-js, vendored as published (ASSET-MODIFICATIONS.md): its exports are its API.
    'packages/ebook/src/vendor/foliate-js/**',
    // the browser page of the speech model's WebAssembly check, served by its run.mjs: its
    // runtime import is a URL of that server, not a module here
    'tools/tts/model/web/page.mjs',
  ],
}

export default config
