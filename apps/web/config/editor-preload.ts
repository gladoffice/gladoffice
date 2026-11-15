// SPDX-License-Identifier: Apache-2.0
// editor-preload.json (docs/spec/shell.md, Opening; No editor before the first open; Idle
// preload of the main editors): each editor's files, those its opening waits for, the lazy
// parts an opened editor fetches while idle and those it loads on first use, with sizes.
import type { OutputBundle, OutputChunk } from 'rollup'
import { findSourceChunk, hasLazyProvenance } from './chunk-graph'
import { chunksFor } from './bundle-files'
import { editorSources } from './build-env'

/**
 * What an opened editor fetches while idle once it has loaded (docs/spec/shell.md, No editor
 * before the first open): the lazy parts it is very likely to need soon, each a module path
 * with its reason. Rare or heavy parts (OCR, the office converter, AI, other languages, rare
 * dialogs) load on first use. A matching chunk brings its static imports; its own lazy
 * imports count only when they match too.
 */
const pdfOutput = [
  { module: /\/node_modules\/pdf-lib\//, why: 'writes the PDF of Print and Export as PDF' },
  { module: /\/packages\/pdf-text\/src\//, why: 'embeds the fonts of an exported PDF' },
  { module: /\/node_modules\/modern-screenshot\//, why: 'draws pages for PDF and PNG export' },
]
/**
 * What an open editor loads on first use, never at its opening, and very likely soon: the
 * idle preload fetches it first for the editors of open tabs, on an unmetered connection
 * only (docs/spec/shell.md, Idle preload of the main editors). Same form as below.
 */
const onUseAfterOpen: Record<string, { module: RegExp; why: string }[]> = {
  docs: [
    {
      module:
        /\/apps\/docs\/src\/web-svelte\/(?:Insert|Draw|Design|Layout|References|Review|View|HeaderFooterTools|TableDesign|TableLayout|PictureTab|ShapeFormatTab)\.svelte$/,
      why: 'the ribbon tabs other than Home (Ribbon.svelte)',
    },
    {
      module:
        /\/apps\/docs\/src\/web-svelte\/(?:Shortcuts|InsertDialog|FieldDialog|Zoom|InsertEquation|ImageViewer|FontDialog|ParagraphDialog|TablePropertiesDialog|TableCellsDialog|DefineBulletDialog|DefineNumberFormatDialog|DefineMultilevelDialog|SetNumberingValueDialog|AdjustListIndentsDialog|PromptModal|PagePreview|Print|WordCount|AutoCorrect|Preferences|ProtectDialog|PasteSpecial|StyleDialog|CropDialog)\.svelte$/,
      why: 'the dialogs (docs-dialogs.ts); not the password prompt, which only an encrypted file needs',
    },
    {
      module:
        /\/apps\/docs\/src\/web-svelte\/(?:NavigationPane|CommentsPanel|StylesPane|ComparePanel)\.svelte$/,
      why: 'the side panels (docs-panels.ts); not Markdown tools, which only a Markdown file shows',
    },
  ],
}
const likelyAfterOpen: Record<string, { module: RegExp; why: string }[]> = {
  docs: [
    { module: /\/apps\/docs\/src\/web\/pdf-export\//, why: 'Print and Export as PDF (File menu)' },
    {
      module: /\/packages\/pdf-text\/src\/subset\.ts$/,
      why: 'the font subsetter and its WASM, for Export as PDF',
    },
  ],
  sheets: [
    { module: /\/apps\/sheets\/src\/web\/save-plan\.ts$/, why: 'every Save' },
    {
      module:
        /\/apps\/sheets\/src\/chrome\/dialogs\/(?:FormatCells|Sort|InsertFunction|GoTo|InsertDeleteCells)Dialog\.svelte/,
      why: 'the Home tab and formula bar dialogs',
    },
    {
      module: /\/apps\/sheets\/src\/chrome\/panels\/FindReplacePanel\.svelte/,
      why: 'Find (Ctrl+F)',
    },
    {
      module:
        /\/packages\/fonts\/src\/FontPicker\.svelte|\/apps\/sheets\/src\/renderer\/gladoffice-fonts\.ts$/,
      why: 'the Home tab font list',
    },
    {
      module:
        /\/apps\/sheets\/src\/(?:web\/print-pages|web\/pdf-fonts|renderer\/print-html|renderer\/print-visuals)\.ts$/,
      why: 'Print and Export as PDF (File menu)',
    },
    ...pdfOutput,
  ],
  pdf: [
    {
      module: /\/packages\/pdf-text\/src\/subset\.ts$|\/packages\/fonts\/src\/index\.ts$/,
      why: 'embeds fonts when a text edit is saved',
    },
  ],
  slides: [
    {
      module: /\/packages\/artboard\/src\/export\/(?:pdf|rasterize)\.ts$/,
      why: 'Export as PDF or PNG, page thumbnails',
    },
    ...pdfOutput,
  ],
  design: [
    {
      module: /\/packages\/artboard\/src\/export\/(?:pdf|rasterize)\.ts$/,
      why: 'Export as PDF or PNG, page thumbnails',
    },
    ...pdfOutput,
  ],
  // Code & Text saves plain text, which needs nothing more
  code: [],
  music: [
    {
      module: /\/apps\/music\/src\/score-export\.ts$/,
      why: 'Export the score as PDF or PNG (File menu)',
    },
    ...pdfOutput,
  ],
}

/**
 * The editors' files in an emitted bundle (`initialAssets`: the shell's), and the source of
 * editor-preload.json. `fail` is the plugin context's `error`.
 */
export function editorPreload(
  bundle: OutputBundle,
  chunks: OutputChunk[],
  initialAssets: string[],
  fail: (message: string) => never,
): {
  editorAssets: Record<string, string[]>
  firstOpenAssets: Record<string, string[]>
  source: string
} {
  const editorAssets: Record<string, string[]> = Object.fromEntries(
    Object.entries(editorSources).map(([kind, source]) => {
      const chunk = findSourceChunk(chunks, source)
      if (!chunk) fail(`Missing editor source in emitted graph: ${kind}`)
      if (!hasLazyProvenance(chunks, chunk.fileName))
        fail(`Editor ${kind} has no dynamic-import provenance.`)
      if (initialAssets.includes(chunk.fileName))
        fail(`Editor ${kind} entered the initial shell dependency graph.`)
      // Fonts remain demand-loaded, including CJK unicode-range subsets.
      return [
        kind,
        [...chunksFor(bundle, chunk.fileName)].filter((file) => /\.(?:js|css|wasm)$/.test(file)),
      ]
    }),
  )
  // What opening an editor downloads before its own import() calls: the budget
  // in quality.md is measured on this list, the prefetch list grows below.
  const firstOpenAssets: Record<string, string[]> = Object.fromEntries(
    Object.entries(editorAssets).map(([kind, files]) => [kind, [...files]]),
  )
  // Sheets imports its dialogs, panels, other languages' dictionaries, the
  // metafile converter and the gateway's CSV, blank-workbook and save code on
  // first use; a first offline use (a new sheet too) still needs them.
  const sheetsLazy =
    /\/apps\/sheets\/src\/|\/packages\/xlsx-gateway\/src\/|\/packages\/docx-engine\/src\/metafile\.ts$/
  // what opening Sheets waits for: the lazy parts below come on first use
  const sheetsOpening = [...editorAssets.sheets!]
  const pending = [...editorAssets.sheets!]
  while (pending.length) {
    const chunk = bundle[pending.pop()!]
    if (chunk?.type !== 'chunk') continue
    for (const lazy of chunk.dynamicImports) {
      const target = bundle[lazy]
      if (target?.type !== 'chunk') continue
      if (!Object.keys(target.modules).some((id) => sheetsLazy.test(id.replaceAll('\\', '/'))))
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
  // the lazy parts an opened editor fetches while idle (likelyAfterOpen above)
  const openingAssets: Record<string, string[]> = {
    ...Object.fromEntries(Object.entries(editorAssets).map(([kind, files]) => [kind, [...files]])),
    sheets: sheetsOpening,
  }
  // the lazy chunks reached from `start` that match `rules`, with their static imports
  const lazyParts = (rules: { module: RegExp }[], start: string[]) => {
    const parts: string[] = []
    const pending = [...start]
    const seen = new Set(start)
    while (pending.length) {
      const chunk = bundle[pending.pop()!]
      if (chunk?.type !== 'chunk') continue
      for (const lazy of chunk.dynamicImports) {
        const target = bundle[lazy]
        if (target?.type !== 'chunk' || seen.has(lazy)) continue
        const ids = Object.keys(target.modules).map((id) => id.replaceAll('\\', '/'))
        if (!rules.some(({ module }) => ids.some((id) => module.test(id)))) continue
        for (const file of chunksFor(bundle, lazy))
          if (/\.(?:js|css|wasm)$/.test(file) && !seen.has(file)) {
            seen.add(file)
            parts.push(file)
            pending.push(file)
          }
      }
    }
    return parts
  }
  const likelyAssets: Record<string, string[]> = {}
  const onUseAssets: Record<string, string[]> = {}
  for (const [kind, rules] of Object.entries(likelyAfterOpen)) {
    const opening = openingAssets[kind]!
    const likely = lazyParts(rules, opening)
    likelyAssets[kind] = likely
    // the on-use parts (onUseAfterOpen above) also start from the likely ones
    const onUse = lazyParts(onUseAfterOpen[kind] ?? [], [...opening, ...likely])
    if (onUse.length) onUseAssets[kind] = onUse
    // the installed app's offline copy holds them too
    for (const file of [...likely, ...onUse])
      if (!editorAssets[kind]!.includes(file)) editorAssets[kind]!.push(file)
  }
  // Vite worker binaries are emitted assets and may not appear in the
  // parent chunk's importedAssets metadata. Include the known engine binary
  // explicitly so precompile remains after-paint and off the main thread.
  for (const file of Object.keys(bundle)) {
    if (/gladoffice_xlsx_wasm_bg[^/]*\.wasm$/.test(file)) {
      editorAssets.sheets!.push(file)
      firstOpenAssets.sheets!.push(file)
      sheetsOpening.push(file)
    }
  }
  // Worker scripts are emitted assets too, reached only through
  // new URL('<name>.js', import.meta.url) in chunk code. Without them a
  // prefetched editor still cannot start its engine for a first offline open.
  const workerScripts = Object.values(bundle)
    .filter((entry) => entry.type === 'asset' && /\.m?js$/.test(entry.fileName))
    .map((entry) => entry.fileName)
  for (const files of [
    ...Object.values(editorAssets),
    ...Object.values(firstOpenAssets),
    ...Object.values(likelyAssets),
    ...Object.values(onUseAssets),
    ...Object.values(openingAssets),
  ]) {
    for (const file of [...files]) {
      const entry = bundle[file]
      if (entry?.type !== 'chunk') continue
      for (const worker of workerScripts)
        if (!files.includes(worker) && entry.code.includes(`"${worker.split('/').pop()}"`))
          files.push(worker)
    }
  }
  return {
    editorAssets,
    firstOpenAssets,
    source: JSON.stringify({
      license: 'SPDX-License-Identifier: Apache-2.0',
      editors: editorAssets,
      // the files an editor's opening waits for, and each one's size, from which
      // the shell shows its download progress (docs/spec/shell.md, Opening)
      opening: openingAssets,
      // what an opened editor fetches while idle (docs/spec/shell.md, No editor
      // before the first open)
      likely: likelyAssets,
      // what an open editor loads on first use, fetched first by the idle preload
      onUse: onUseAssets,
      sizes: Object.fromEntries(
        [...new Set(Object.values(editorAssets).flat())].map((file) => {
          const entry = bundle[file]!
          const content = entry.type === 'chunk' ? entry.code : entry.source
          return [
            file,
            typeof content === 'string' ? Buffer.byteLength(content) : content.byteLength,
          ]
        }),
      ),
    }),
  }
}
