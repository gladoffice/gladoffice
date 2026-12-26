// SPDX-License-Identifier: Apache-2.0
/**
 * SVG assets as pictures (docs/spec/svg-editor.md, SVG assets): an asset's file placed as
 * every SVG file is placed (`importImageFile`), into the selected empty placeholder or as a
 * new picture element; a library asset (docs/spec/svg-asset-library.md, 11) goes in as
 * native elements. Loaded with a dropped or uploaded library asset, an asset the SVG
 * vector asset library inserts (docs/spec/libraries.md, 5) or the AI's asset tools, never
 * in a first open.
 */
import { svgSamples, type SvgAsset } from '../host/capabilities'
import { importImageFile } from '../export/images'
import { editor, findElement } from '../store/editorStore.svelte'
import type { CanvasElement, GroupElement } from '../types'
import { createImage } from '../utils/factory'
import { insertElements, pictureWidth } from '../components/actions'
import {
  pictureStart,
  selectedPlaceholderId,
  startedFrame,
} from '../components/canvas/placeholders'
import { libraryAssetText } from './artwork'
import { assetElements } from './svg-asset-native'

/** a native asset's swatch controls for the context toolbar, loaded with this module */
export { default as AssetSwatches } from '../components/toolbar/AssetSwatches.svelte'

/** An asset's file, fetched */
async function assetFile(
  asset: Pick<SvgAsset, 'id' | 'name' | 'url'>,
  fetcher: typeof fetch,
): Promise<File> {
  const { name, bytes } = await (await svgSamples()).fetchSvgAsset(asset, fetcher)
  return new File([bytes as BlobPart], name, { type: 'image/svg+xml' })
}

/** An asset's file as a picture source: its own bytes as an SVG data URL, its aspect */
export async function svgAssetPicture(
  asset: Pick<SvgAsset, 'id' | 'name' | 'url'>,
  fetcher: typeof fetch = fetch,
): Promise<{ src: string; aspect: number }> {
  return importImageFile(await assetFile(asset, fetcher))
}

/**
 * Place an asset as an upload is placed: into the selected empty placeholder, else as a new
 * picture element named after it; a library asset as native elements (`placeAssetMarkup`).
 * The id of the picture or asset group it went into.
 */
export async function placeSvgAsset(
  asset: Pick<SvgAsset, 'id' | 'name' | 'url' | 'pack'>,
  fetcher: typeof fetch = fetch,
): Promise<string> {
  const file = await assetFile(asset, fetcher)
  const text = await libraryAssetText(file)
  if (text) return placeAssetMarkup(text, { name: asset.name, pack: asset.pack })
  // a sample: its id, no pack (svg-asset-library.md, 13 Provenance)
  const { src, aspect } = await importImageFile(file)
  const placeholderId = selectedPlaceholderId()
  if (placeholderId) {
    editor.setImageSource([placeholderId], src, aspect, undefined, asset.id)
    return placeholderId
  }
  const width = pictureWidth()
  const picture = createImage({
    src,
    naturalAspect: aspect,
    width,
    height: Math.round(width / (aspect || 1)),
    name: asset.name,
  })
  picture.assetId = asset.id
  insertElements([picture])
  return picture.id
}

/** the asset group with the pack it was read from, when known */
function withPack(group: GroupElement, pack: string | undefined): GroupElement {
  if (pack) group.assetPack = pack
  return group
}

/** put `el` where the element `id` is, in the same list (groups included) */
function replaceIn(list: CanvasElement[], id: string, el: CanvasElement): boolean {
  const i = list.findIndex((e) => e.id === id)
  if (i >= 0) return (void list.splice(i, 1, el), true)
  return list.some((e) => e.type === 'group' && replaceIn(e.children, id, el))
}

/**
 * A library asset's markup inserted as native elements (svg-asset-library.md, 11), one
 * undo step of its own (a drag may go on while its file is read), the asset group selected:
 * into the empty placeholder `placeholderId` (by default the selected one), fitted and
 * centred in its box, in its place in the stacking order; else centred on `at` (a drop) or
 * on the visible page, at a picture's width. `pack`: the library pack it was read from,
 * recorded on the group (section 13, Provenance). On the page it was started on (`from`),
 * selected when that page is shown. The asset group's id.
 */
export function placeAssetMarkup(
  svg: string,
  where: {
    name?: string
    pack?: string
    placeholderId?: string | null
    at?: { x: number; y: number }
  } = {},
  from = pictureStart(),
): string {
  const pageIndex = editor.landing(from.page)
  const frame =
    where.placeholderId === undefined
      ? startedFrame(from)
      : findElement(editor.doc.pages[pageIndex]!, where.placeholderId ?? '')
  if (frame) {
    const box = { width: frame.width, height: frame.height }
    const native = assetElements(svg, { box }, where.name)
    const group = withPack(native.group, where.pack)
    group.x = Math.round(frame.x + (box.width - native.frame.width) / 2 + group.x)
    group.y = Math.round(frame.y + (box.height - native.frame.height) / 2 + group.y)
    editor.mapApart((d) => void replaceIn(d.pages[pageIndex]!.elements, frame.id, group))
    if (pageIndex === editor.pageIndex) editor.select([group.id])
    return group.id
  }
  const group = withPack(
    assetElements(svg, { width: pictureWidth() }, where.name).group,
    where.pack,
  )
  if (!where.at) {
    editor.apart(() => insertElements([group], { from }))
    return group.id
  }
  group.x = Math.round(where.at.x - group.width / 2)
  group.y = Math.round(where.at.y - group.height / 2)
  editor.apart(() => editor.addLate([group], from.page))
  return group.id
}
