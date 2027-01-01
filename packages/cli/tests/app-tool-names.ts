// SPDX-License-Identifier: Apache-2.0
// The app assistants' tool names, which the command line and MCP must not name unless one of
// their tools or ops shares the name (docs/spec/agent-editors.md, Guides per surface).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { AGENT_TOOLS as DOCS_APP_TOOLS } from '@gladoffice/docs-core/ai/tools'
import { REFERENCE_TOOLS } from '@gladoffice/docs-core/ai/reference-tools'
import { textTools } from '@gladoffice/code/agent/tools'
import { TEXT_RENDER } from '@gladoffice/code/agent/render'
import { musicTools } from '@gladoffice/music/agent/surface'
import { audioTools } from '@gladoffice/audio/agent/surface'
import { subtitleTools } from '@gladoffice/subtitles/agent/surface'
import { artboardTools } from '@gladoffice/artboard/agent/tools'
import { ARTBOARD_RENDER } from '@gladoffice/artboard/agent/render'
import { SVG_ASSET_SEARCH_TOOL, pictureSearchTool } from '@gladoffice/platform/library-search-tools'
import { GUIDE_TOOL } from '@gladoffice/platform/op-catalog'
import { IN_APP_TOOLS } from '../src/surface'

/**
 * The Docs assistant's tool names: the shared catalog's, and those its surface adds, read from
 * its source (its module needs the app's window types).
 */
export function docsAppTools(): string[] {
  const ai = join(__dirname, '../../../apps/docs/src/renderer/ai')
  const surface = readFileSync(join(ai, 'agent-surface.ts'), 'utf8')
  const own = [...surface.matchAll(/^ {2}name: '([a-z_]+)'/gm)].map((m) => m[1]!)
  // each list the surface joins to the catalog's; a new one has to be named here
  const joined = [...surface.matchAll(/^ {6}\.concat\((.+)\)$/gm)].map((m) => m[1])
  if (
    own.join() !== 'create_document' ||
    joined.join('; ') !==
      'created; options.pagePreview ? [DOCS_RENDER] : []; DOCS_LIBRARY_TOOLS; options.stores && available.references ? REFERENCE_TOOLS : []'
  )
    throw new Error(`the Docs tool list moved: ${own.join()}; ${joined.join('; ')}`)
  return [
    ...[...DOCS_APP_TOOLS, ...REFERENCE_TOOLS].map((tool) => tool.name),
    ...own,
    TEXT_RENDER.tool.name,
    pictureSearchTool('').tool.name,
    SVG_ASSET_SEARCH_TOOL.tool.name,
  ]
}

/**
 * The Sheets assistant's tool names, read from its source (its module needs the app's window
 * types): the workbook tools and the dock's own (create_document, merge_attached_workbooks).
 */
export function sheetsAppTools(): string[] {
  const ai = join(__dirname, '../../../apps/sheets/src/renderer/ai')
  const source = readFileSync(join(ai, 'tools/definitions.ts'), 'utf8')
  const list = source.slice(source.indexOf('export const WORKBOOK_TOOLS'))
  const names = [...list.matchAll(/^ {4}name: '([a-z_]+)'/gm)].map((m) => m[1]!)
  const dock = readFileSync(join(ai, 'shared-agent.ts'), 'utf8')
  names.push(...[...dock.matchAll(/^ {2}name: '([a-z_]+)'/gm)].map((m) => m[1]!))
  if (!names.includes('get_workbook_context') || !names.includes('create_document'))
    throw new Error('the Sheets tool list moved')
  return names
}

/**
 * The Image assistant's tool names, read from its surface's `pictureTools` (the module needs
 * the editor's Svelte strings): each `name: '…'`, the shared picture_search and guide, and the
 * tools of a `…_TOOL` constant, which it adds for some providers.
 */
export function imageAppTools(): string[] {
  const source = readFileSync(join(__dirname, '../../image-editor/src/agent/surface.ts'), 'utf8')
  const start = source.indexOf('function pictureTools')
  const list = source.slice(start, source.indexOf('\n}\n', start))
  const names = [...list.matchAll(/^ {8}name: '([a-z_]+)'/gm)].map((m) => m[1]!)
  if (list.includes('pictureSearchTool(')) names.push(pictureSearchTool('').tool.name)
  if (list.includes('guideTool(')) names.push(GUIDE_TOOL)
  const added = [...source.matchAll(/^const [A-Z_]+_TOOL\b[^{]*\{\n {2}name: '([a-z_]+)'/gm)]
  names.push(...added.map((m) => m[1]!))
  if (!names.includes('image_apply')) throw new Error('the Image tool list moved')
  return names
}

/**
 * The Slides assistant's tool names: the artboard surface's tools for an open deck (Slides
 * edits a .pptx as a design; artboard agent/surface.ts `tools`), its video tools left out.
 */
export function slidesAppTools(): string[] {
  const { common, pictures, generated, svgAssets, slides, templates, styles } = artboardTools()
  return [
    ARTBOARD_RENDER,
    ...common,
    ...pictures,
    ...generated,
    ...svgAssets,
    ...slides,
    ...templates,
    ...styles,
  ].map((t) => t.tool.name)
}

/** every app assistant's tool names, once each */
export function appToolNames(): string[] {
  return [
    ...new Set([
      ...IN_APP_TOOLS,
      ...docsAppTools(),
      ...sheetsAppTools(),
      ...[...textTools(), TEXT_RENDER].map((t) => t.tool.name),
      ...musicTools().map((t) => t.tool.name),
      ...audioTools().map((t) => t.tool.name),
      ...subtitleTools().map((t) => t.tool.name),
      ...Object.values(artboardTools())
        .flat()
        .map((t) => t.tool.name),
    ]),
  ]
}
