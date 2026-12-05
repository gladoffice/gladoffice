// SPDX-License-Identifier: Apache-2.0
/**
 * The Docs agent's library pictures and SVG assets (docs/spec/agent-editors.md, Library
 * pictures and SVG assets in Docs and PDF): `picture_search` and `svg_asset_search`, and an
 * `insert_picture` / `replace_picture` that names a library item (`name`, `asset`) in place
 * of an attachment. The item is made as Insert › Picture's Image library… and SVG library…
 * make it (a WebP converted for Word; an SVG asset as an SVG picture over its PNG). The
 * catalog lists the searches' definitions at once; their code (the image editor's and the
 * SVG editor's) loads on the first call, never in Docs' first open (kindBuild's
 * `onUseAfterOpen` keeps it for a first offline call).
 */
import type { AgentToolCapability, AgentToolDef, ToolExecution } from '@gladoffice/platform'
import { toBase64 } from '@gladoffice/platform/base64'
import { rasterPictureAttrs, svgPictureAttrsFor } from '@gladoffice/docs-core/editor/image-actions'
import type { SvgRasterizer } from '@gladoffice/docs-core/editor/svg-picture'
import { t } from '@gladoffice/docs-core/i18n/locale'
import { SVG_ASSET_SEARCH_TOOL, pictureSearchTool } from '@gladoffice/platform/library-search-tools'

const pictureSearch = () => import('@gladoffice/image-editor/picture-search-tool')
const svgAssets = () => import('@gladoffice/svg/asset-tools')

/** the shared search with a shorter description (its fields all kept): Docs' manifest has a byte budget */
const brief = (tool: AgentToolCapability, description: string): AgentToolCapability => ({
  ...tool,
  tool: { ...tool.tool, description },
})

export const DOCS_LIBRARY_TOOLS: AgentToolCapability[] = [
  brief(
    pictureSearchTool(''),
    'Find GladOffice library pictures (never generated) by words in any language; kinds reach textures, patterns, graphics, decorations, logos; type filters (photo, 3d…). Then insert_picture {name}.',
  ),
  brief(
    SVG_ASSET_SEARCH_TOOL,
    'Find GladOffice SVG assets (icons, illustrations, characters) by words in any language; for people prefer humaaans, open-peeps, kenney-toon, kenney-shape. Then insert_picture {asset}.',
  ),
]

/**
 * insert_picture and replace_picture as the app offers them: a library `name` (and for an
 * insert an SVG `asset`) beside `url`, exactly one given. The command line's catalog keeps the
 * editor's own definitions (it has no library here).
 */
export function withLibrarySources(tool: AgentToolDef): AgentToolDef {
  if (tool.name !== 'insert_picture' && tool.name !== 'replace_picture') return tool
  const schema = tool.inputSchema as { properties: Record<string, unknown>; required?: string[] }
  const insert = tool.name === 'insert_picture'
  return {
    ...tool,
    description: tool.description.replace(
      /^([^.]+?)( at a block position|, like Picture)/,
      `$1 (or a library picture: name${insert ? '; an SVG asset: asset' : ''})$2`,
    ),
    inputSchema: {
      ...schema,
      properties: {
        ...schema.properties,
        name: { type: 'string', description: 'from picture_search' },
        ...(insert ? { asset: { type: 'string', description: 'from svg_asset_search' } } : {}),
      },
      required: (schema.required ?? []).filter((key) => key !== 'url'),
    },
  }
}

const NAMES = new Set(DOCS_LIBRARY_TOOLS.map(({ tool }) => tool.name))
export const isDocsLibraryTool = (name: string): boolean => NAMES.has(name)

/** `picture_search` or `svg_asset_search` in the interface language `lang` */
export async function runDocsLibraryTool(
  name: string,
  input: Record<string, unknown>,
  lang: string,
): Promise<ToolExecution> {
  const found =
    name === 'picture_search'
      ? await (await pictureSearch()).searchLibraryPictures(input)
      : await (await svgAssets()).searchSvgAssetHits(input, lang)
  const query = String(input.query ?? '')
  const summary = t(name === 'picture_search' ? 'aiSumPictureSearch' : 'aiSumSvgAssetSearch', {
    query,
  })
  if ('error' in found) return { output: found.error, isError: true, summary, mutated: false }
  return { output: JSON.stringify(found), summary, mutated: false }
}

/** what the input names: an attachment (`url`), a library picture or an SVG asset */
type PictureSource = 'url' | 'name' | 'asset'

/** The one picture source of an insert_picture or replace_picture input, or why not. */
export function pictureSource(
  tool: string,
  input: Record<string, unknown>,
): PictureSource | { error: string } {
  const given = (['url', 'name', 'asset'] as const).filter((key) => input[key] !== undefined)
  if (given.length !== 1) return { error: 'give exactly one of url, name or asset' }
  if (given[0] === 'asset' && tool === 'replace_picture')
    return {
      error:
        'replace_picture takes a picture (url or name); insert an SVG asset with insert_picture',
    }
  return given[0]!
}

/**
 * The input the editor's tool runs with for a library source: `url` a PNG, JPEG or GIF data
 * URL, and for an SVG asset its `svg`; the model's own `svg` is never kept. An error the
 * model sees when the library has no such item or it cannot be made.
 */
export async function libraryPictureInput(
  input: Record<string, unknown>,
  source: 'name' | 'asset',
  lang: string,
  rasterize?: SvgRasterizer,
): Promise<{ input: Record<string, unknown> } | { error: string }> {
  const { name, asset, svg: _ignored, ...rest } = input
  if (source === 'name') {
    const file = await (await pictureSearch()).libraryPictureFile(name)
    if ('error' in file) return file
    const attrs = await rasterPictureAttrs(
      `data:${file.mimeType};base64,${toBase64(file.bytes)}`,
      file.title,
    )
    if (!attrs)
      return { error: `the library picture "${String(name)}" cannot be put in a Word file` }
    const altText = rest.altText ?? file.title
    return { input: { ...rest, url: attrs.imageDataUrl, altText } }
  }
  const found = await (await svgAssets()).svgAssetById(asset, lang)
  if ('error' in found) return found
  const label = found.name.replace(/\.svg$/i, '')
  try {
    const attrs = await svgPictureAttrsFor(found.text, label, rasterize)
    const altText = rest.altText ?? label
    // the menu's size: the PNG fallback is drawn larger, for sharpness (review r6)
    const sized =
      rest.width === undefined && rest.height === undefined
        ? {
            width: `${String(attrs.imageWidthPx)}px`,
            height: `${String(attrs.imageHeightPx)}px`,
          }
        : {}
    return { input: { ...rest, ...sized, url: attrs.imageDataUrl, svg: found.text, altText } }
  } catch {
    return { error: `the SVG asset "${String(asset)}" could not be drawn` }
  }
}
