// SPDX-License-Identifier: Apache-2.0
/**
 * SVG assets as pictures (docs/spec/svg-editor.md, SVG assets): an asset's file placed as
 * every SVG file is placed (`importImageFile`), into the selected empty placeholder or as a
 * new picture element. Loaded with the Uploads panel's assets source or the AI's asset tools,
 * never in a first open.
 */
import { svgSamples, type SvgAsset } from '../host/capabilities'
import { importImageFile } from '../export/images'
import { editor } from '../store/editorStore.svelte'
import { createImage } from '../utils/factory'
import { designScale, insertElements } from '../components/actions'
import { selectedPlaceholderId } from '../components/canvas/placeholders'

/** An asset's file as a picture source: its own bytes as an SVG data URL, its aspect */
export async function svgAssetPicture(
  asset: Pick<SvgAsset, 'id' | 'name' | 'url'>,
  fetcher: typeof fetch = fetch,
): Promise<{ src: string; aspect: number }> {
  const { name, bytes } = await (await svgSamples()).fetchSvgAsset(asset, fetcher)
  return importImageFile(new File([bytes as BlobPart], name, { type: 'image/svg+xml' }))
}

/**
 * Place an asset as an upload is placed: into the selected empty placeholder, else as a new
 * picture element named after it. The id of the picture it went into.
 */
export async function placeSvgAsset(
  asset: Pick<SvgAsset, 'id' | 'name' | 'url'>,
  fetcher: typeof fetch = fetch,
): Promise<string> {
  const { src, aspect } = await svgAssetPicture(asset, fetcher)
  const placeholderId = selectedPlaceholderId()
  if (placeholderId) {
    editor.setImageSource([placeholderId], src, aspect)
    return placeholderId
  }
  const width = Math.round(Math.min(480 * designScale(), editor.doc.width * 0.6))
  const picture = createImage({
    src,
    naturalAspect: aspect,
    width,
    height: Math.round(width / (aspect || 1)),
    name: asset.name,
  })
  insertElements([picture])
  return picture.id
}
