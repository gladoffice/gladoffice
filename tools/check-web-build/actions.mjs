// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { manifestGraph, staticClosure } from './first-open-time.mjs'
import { chunksWithModule } from './graph.mjs'

export const COMMON_ACTIONS = Object.freeze([
  {
    kind: 'docs',
    name: 'first chart drawn',
    module: /\/packages\/docs-core\/src\/editor\/protected-render\/chart-svg\.ts$/,
  },
  {
    kind: 'docs',
    name: 'open an .md, .txt or .html file',
    module: /\/apps\/docs\/src\/web\/markdown-session\.ts$/,
  },
  {
    kind: 'docs',
    name: 'Save As Markdown, AI create_document',
    module: /\/apps\/docs\/src\/renderer\/markdown-files\.ts$/,
  },
  {
    kind: 'docs',
    name: 'HTML export',
    module: /\/apps\/docs\/src\/renderer\/html-export\.ts$/,
  },
  {
    kind: 'docs',
    name: 'Export as PDF',
    module: /\/apps\/docs\/src\/web\/pdf-export\/[^/]+\.ts$/,
  },
  { kind: 'docs', name: 'Print dialog', module: /\/apps\/docs\/src\/web-svelte\/Print\.svelte$/ },
  { kind: 'docs', name: 'Insert tab', module: /\/apps\/docs\/src\/web-svelte\/Insert\.svelte$/ },
  {
    kind: 'docs',
    name: 'Navigation pane',
    module: /\/apps\/docs\/src\/web-svelte\/NavigationPane\.svelte$/,
  },
  {
    kind: 'docs',
    name: 'equation LaTeX parser',
    module: /\/packages\/math-latex\/src\/parse\.ts$/,
  },
  { kind: 'docs', name: 'AI panel', module: /\/packages\/ai-web\/src\/AgentPanel\.svelte$/ },
  {
    kind: 'slides',
    name: 'Present',
    module: /\/packages\/artboard\/src\/components\/dialogs\/PresentMode\.svelte$/,
  },
  {
    kind: 'slides',
    name: 'Export dialog',
    module: /\/packages\/artboard\/src\/components\/dialogs\/ExportDialog\.svelte$/,
  },
  { kind: 'slides', name: 'Export as PDF', module: /\/packages\/artboard\/src\/export\/pdf\.ts$/ },
  {
    kind: 'slides',
    name: 'Export as PNG',
    module: /\/packages\/artboard\/src\/export\/rasterize\.ts$/,
  },
  {
    kind: 'slides',
    name: 'Print',
    module: /\/packages\/artboard\/src\/components\/print\/PrintDialog\.svelte$/,
  },
  {
    kind: 'slides',
    name: 'Elements panel',
    module: /\/packages\/artboard\/src\/components\/panels\/ElementsPanel\.svelte$/,
  },
  {
    kind: 'slides',
    name: 'template library',
    module: /\/packages\/artboard\/src\/components\/library\/TemplateLibrary\.svelte$/,
  },
  {
    kind: 'slides',
    name: 'first page-turning wheel',
    module: /\/packages\/ui\/src\/wheel-zoom\.ts$/,
  },
  { kind: 'slides', name: 'AI panel', module: /\/packages\/ai-web\/src\/AgentPanel\.svelte$/ },
  {
    kind: 'design',
    name: 'website Standard pages block',
    module: /\/packages\/artboard\/src\/components\/panels\/StandardPagesBlock\.svelte$/,
  },
  {
    kind: 'design',
    name: 'website add menu',
    module: /\/packages\/artboard\/src\/components\/panels\/SiteAddMenu\.svelte$/,
  },
  {
    kind: 'design',
    name: 'website Auto-generated mark',
    module: /\/packages\/artboard\/src\/components\/panels\/GeneratedBadge\.svelte$/,
  },
  {
    kind: 'design',
    name: 'website Post details',
    module: /\/packages\/artboard\/src\/components\/dialogs\/PostDetailsDialog\.svelte$/,
  },
  {
    kind: 'sheets',
    name: 'template preview of a fly-through template',
    module: /\/packages\/artboard\/src\/(?:fly-through|stage)\/shot\.ts$/,
  },
  {
    kind: 'email',
    name: 'HTML body',
    module: /\/packages\/(?:viewer-email\/src\/sanitize|ui\/src\/content-frame)\.ts$/,
  },
])

/** The files and Brotli bytes still needed for an action. */
export function actionCost(action, { report, preload, graph }) {
  const chunks = chunksWithModule(report, action.module).filter(
    (file) => !file.startsWith('worker:'),
  )
  const opening = staticClosure(
    [
      ...(preload.opening?.[action.kind] ?? []),
      ...report.initialJavaScript.map(({ file }) => file),
    ],
    graph,
  )
  // Set.prototype.difference is newer than the tools' TypeScript lib
  const without = (set, other) => new Set([...set].filter((file) => !other.has(file)))
  const cold = without(staticClosure(chunks, graph), opening)
  const afterLikely = without(cold, staticClosure(preload.likely?.[action.kind] ?? [], graph))
  const sizes = new Map(report.sizes.map(({ file, brotli }) => [file, brotli]))
  const brotliOf = (files) => [...files].reduce((total, file) => total + (sizes.get(file) ?? 0), 0)
  return {
    files: cold.size,
    brotli: brotliOf(cold),
    filesAfterLikely: afterLikely.size,
    brotliAfterLikely: brotliOf(afterLikely),
    found: chunks.length > 0,
  }
}

export function actionsTable({ report, preload, graph }) {
  const columns = ['Files', 'KiB Brotli', 'Files after likely', 'KiB Brotli after likely']
  const kindWidth = Math.max(...COMMON_ACTIONS.map(({ kind }) => kind.length))
  const nameWidth = Math.max(...COMMON_ACTIONS.map(({ name }) => name.length))
  const label = (kind, name) => `${kind.padEnd(kindWidth)}  ${name.padEnd(nameWidth)}  `
  const format = (values) =>
    values.map((value, index) => String(value).padStart(columns[index].length)).join('  ')
  const kib = (bytes) => (bytes / 1024).toFixed(1)
  return [
    label('Kind', 'Action') + format(columns),
    ...COMMON_ACTIONS.map((action) => {
      const { files, brotli, filesAfterLikely, brotliAfterLikely, found } = actionCost(action, {
        report,
        preload,
        graph,
      })
      const cost = found
        ? format([files, kib(brotli), filesAfterLikely, kib(brotliAfterLikely)])
        : 'not in this build'
      return label(action.kind, action.name) + cost
    }),
  ]
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dist = resolve(process.argv[2] ?? fileURLToPath(new URL('../../dist', import.meta.url)))
  const read = (file) => JSON.parse(readFileSync(resolve(dist, file), 'utf8'))
  const report = read('gladoffice-build.json')
  const preload = read('editor-preload.json')
  const graph = manifestGraph(read('.vite/manifest.json'))
  console.log(actionsTable({ report, preload, graph }).join('\n'))
}
