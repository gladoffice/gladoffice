// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { PickImageResult } from '../shared/ipc'
import { withPlace } from './paste-source'
import type { NewImage } from '@gladoffice/docx-engine'
import type { Editor, JSONContent } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { blobToDataUrl, fromBase64, toBase64 } from '@gladoffice/platform/base64'
import { t } from '../i18n/locale'
import { cellOf, insertBlock, insertInline } from './place'
import { newRunPictureXml } from './run-picture'
import {
  svgBase64,
  svgDataUrl,
  svgFit,
  svgPictureAttrs,
  svgPng,
  svgTextOf,
  type SvgRasterizer,
} from './svg-picture'

const MAX_IMAGE_WIDTH_PX = 620 // ~content width of a US Letter page at 96dpi

export async function imageSizeOf(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight })
    img.onerror = () => reject(new Error('Failed to read image'))
    img.src = dataUrl
  })
}

/**
 * Attrs that put new bytes into an existing picture block (Change Picture, Crop,
 * Remove Background). The display width stays, the height follows the new aspect
 * ratio. An opened picture keeps its drawing XML (wrap, position, docxIndex) and
 * swaps only the media bytes on save; a new one rebuilds its genImage.
 */
export function replacedPictureAttrs(
  attrs: Record<string, unknown>,
  image: {
    base64: string
    mime: 'image/png' | 'image/jpeg' | 'image/gif'
    /** the picture's new SVG (markup), the bytes above its PNG fallback; without it the picture is raster */
    svg?: string
  },
  natural: { width: number; height: number },
): Record<string, unknown> {
  const currentW = Number(attrs.imageWidthPx) || Math.min(natural.width, MAX_IMAGE_WIDTH_PX)
  const width = Math.max(1, Math.round(currentW))
  const height = Math.max(1, Math.round((currentW * natural.height) / natural.width))
  const altText = (attrs.genImage as NewImage | null)?.altText
  const isOriginal = attrs.docxIndex !== null && attrs.docxIndex !== undefined
  const bytes = {
    base64: image.base64,
    mime: image.mime,
    ...(image.svg !== undefined ? { svgBase64: svgBase64(image.svg) } : {}),
  }
  return {
    imageDataUrl: `data:${image.mime};base64,${image.base64}`,
    imageSvg: image.svg !== undefined ? svgDataUrl(image.svg) : null,
    imageWidthPx: width,
    imageHeightPx: height,
    imageCrop: null,
    imageFillRect: null,
    ...(isOriginal
      ? { imageReplace: bytes }
      : // a fresh genImage: an SVG twin or other payload of the old bytes must not survive
        { genImage: { ...bytes, widthPx: width, heightPx: height, altText } }),
  }
}

/** Crop fractions of the source picture: left/top/right/bottom edges, 0-1, left < right, top < bottom. */
export interface CropRect {
  l: number
  t: number
  r: number
  b: number
}

/** The kept part in whole pixels, as the app's canvas and the CLI's codecs both cut it. */
export function cropBox(crop: CropRect, width: number, height: number) {
  return {
    sx: Math.round(crop.l * width),
    sy: Math.round(crop.t * height),
    sw: Math.max(1, Math.round((crop.r - crop.l) * width)),
    sh: Math.max(1, Math.round((crop.b - crop.t) * height)),
  }
}

/** The Crop dialog's raster crop: the kept part of `image` re-encoded (JPEG stays JPEG, others PNG). */
export function cropImageDataUrl(image: HTMLImageElement, crop: CropRect, sourceDataUrl: string) {
  const { sx, sy, sw, sh } = cropBox(crop, image.naturalWidth, image.naturalHeight)
  const canvas = document.createElement('canvas')
  canvas.width = sw
  canvas.height = sh
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas unavailable')
  context.drawImage(image, sx, sy, sw, sh, 0, 0, sw, sh)
  return /^data:image\/jpeg/.test(sourceDataUrl)
    ? canvas.toDataURL('image/jpeg', 0.92)
    : canvas.toDataURL('image/png')
}

/** Load a data URL into an image element (for cropImageDataUrl). */
export function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Failed to read image'))
    img.src = dataUrl
  })
}

/** A WebP or AVIF picture as a PNG or JPEG data URL; null when it cannot be decoded. */
async function officeDataUrl(base64: string, mime: 'image/webp' | 'image/avif') {
  const { browserConvertPicture, pictureFormat } = await import('@gladoffice/ooxml-repair')
  const bytes = fromBase64(base64)
  return drawnPicture(await browserConvertPicture()?.(bytes, mime, pictureFormat(bytes)))
}

function drawnPicture(out: Uint8Array | null | undefined) {
  if (!out) return null
  const type = out[0] === 0xff ? 'image/jpeg' : 'image/png'
  const encoded = toBase64(out)
  return { mime: type, base64: encoded, dataUrl: `data:${type};base64,${encoded}` }
}

/**
 * A JPEG turned by its Exif orientation drawn upright at its turned size, as the agent's
 * pictures are (not every reader of the Word file applies the orientation); null when it is
 * upright or nothing can draw it.
 */
async function uprightJpeg(base64: string, natural: { width: number; height: number }) {
  const bytes = fromBase64(base64)
  const { jpegOrientation } = await import('@gladoffice/ooxml-repair/jpeg')
  if (jpegOrientation(bytes) <= 1) return null
  const { browserConvertPicture } = await import('@gladoffice/ooxml-repair')
  return drawnPicture(await browserConvertPicture()?.(bytes, 'image/jpeg', 'scan', natural))
}

/** an unreadable picture pastes nothing */
export function pastedPicture(blob: Blob) {
  return blobToDataUrl(blob)
    .then((url) => pictureAttrsOf(url, 'Image (pasted)'))
    .catch(() => null)
}

export function pickedPicture(picked: PickImageResult | null) {
  if (!picked) return null
  const url = `data:${picked.mime};base64,${picked.base64}`
  return pictureAttrsOf(url, t('ribbonPictureLabel', { name: picked.name })).catch(() => null)
}

export function insertImageViaDialog(
  editor: Editor,
  isCurrent: () => boolean,
  pickImage: () => Promise<PickImageResult | null>,
) {
  return withPlace(editor, 'picture', async (insert) => {
    const attrs = await pickedPicture(await pickImage())
    return !!attrs && isCurrent() && insert(() => placePicture(editor, attrs))
  })
}

/** Insert an image from a data URL at the cursor, scaled to the content width. */
export async function insertImageFromDataUrl(
  editor: Editor,
  dataUrl: string,
  label = t('ribbonPicture'),
  isCurrent: () => boolean = () => true,
  {
    size,
    attrs: more,
  }: {
    /** the display size of a 3D picture, and its attributes (docs-model3d.md) */
    size?: { width: number; height: number }
    attrs?: Record<string, unknown>
  } = {},
): Promise<boolean> {
  if (editor.isDestroyed || !editor.isEditable || !isCurrent()) return false
  return withPlace(editor, 'picture', async (insert) => {
    const attrs = await pictureAttrsOf(dataUrl, label, size).catch(() => null)
    return !!attrs && isCurrent() && insert(() => placePicture(editor, { ...attrs, ...more }))
  })
}

/** A picture a person or an op adds, without its camera data (docs/spec/office-hidden-data.md). */
export async function withoutCameraData(dataUrl: string): Promise<string> {
  return (await import('@gladoffice/ooxml-repair/picture')).stripPictureUrl(dataUrl)
}

/** An added picture's attributes from a data URL, SVG or raster; null when it is no picture Word holds. */
export async function pictureAttrsOf(
  dataUrl: string,
  label: string,
  size?: { width: number; height: number },
): Promise<Record<string, unknown> | null> {
  dataUrl = await withoutCameraData(dataUrl)
  if (!/^data:image\/svg\+xml[;,]/.test(dataUrl)) return rasterPictureAttrs(dataUrl, label, size)
  const text = svgTextOf(dataUrl)
  return text === null ? null : svgPictureAttrsFor(text, label)
}

/**
 * A raster picture's attributes from a data URL: the slow work of an insert (a WebP or AVIF
 * converted for Word, its size read), done before anything is placed (a library item's
 * all-or-nothing insert, docs-insert-ui.md, Picture). Null when it is no picture Word holds.
 */
export async function rasterPictureAttrs(
  dataUrl: string,
  label: string,
  size?: { width: number; height: number },
): Promise<Record<string, unknown> | null> {
  const m = /^data:([^;]+);base64,(.*)$/s.exec(dataUrl)
  if (!m) return null
  let [mime, base64] = [m[1], m[2]]
  // a converted WebP or AVIF has no Exif to read
  const jpeg = mime === 'image/jpeg'
  if (mime === 'image/webp' || mime === 'image/avif') {
    // Word files hold PNG or JPEG (docs/spec/architecture.md, Office compatibility on save)
    const converted = await officeDataUrl(base64, mime)
    if (!converted) return null
    ;({ dataUrl, mime, base64 } = converted)
  }
  if (!/^image\/(png|jpeg|gif)$/.test(mime)) return null
  const natural = size ?? (await imageSizeOf(dataUrl))
  if (jpeg) {
    const upright = await uprightJpeg(base64, natural)
    if (upright) ({ dataUrl, mime, base64 } = upright)
  }
  const scale = Math.min(1, MAX_IMAGE_WIDTH_PX / natural.width)
  const widthPx = Math.round(natural.width * scale)
  const heightPx = Math.round(natural.height * scale)
  return {
    label,
    imageDataUrl: dataUrl,
    imageWidthPx: widthPx,
    imageHeightPx: heightPx,
    genImage: { base64, mime, widthPx, heightPx },
  }
}

/** An SVG picture's attributes (its PNG fallback rasterised): the slow work of an insert. */
export async function svgPictureAttrsFor(
  text: string,
  label: string,
  rasterize: SvgRasterizer = svgPng,
): Promise<Record<string, unknown>> {
  return { ...(await svgPictureAttrs(text, svgFit(text, MAX_IMAGE_WIDTH_PX), rasterize)), label }
}

/**
 * A picked picture as PNG, JPEG or GIF, the kinds a Word part holds (a SmartArt node picture,
 * docs/spec/smartart.md), prepared as an inserted picture is. Null when it cannot be.
 */
export async function wordPictureSrc(
  dataUrl: string,
  rasterize: SvgRasterizer = svgPng,
): Promise<string | null> {
  const svg = /^data:image\/svg\+xml[;,]/.test(dataUrl) ? svgTextOf(dataUrl) : null
  const attrs =
    svg === null
      ? await rasterPictureAttrs(dataUrl, '')
      : await svgPictureAttrsFor(svg, '', rasterize)
  return (attrs?.imageDataUrl as string | undefined) ?? null
}

/**
 * A new picture beside the selection (docs-insert-ui.md, Place), or `over` it as a paste goes:
 * inline in a cell, header, footer or text box, else a block of its own.
 */
export function placePicture(
  editor: Editor,
  attrs: Record<string, unknown>,
  { over = false, focus = true } = {},
) {
  const chain = focus ? editor.chain().focus() : editor.chain()
  const cell = cellOf(editor.state)
  // a line of text cannot hold a 3D picture
  if ((cell || !editor.schema.nodes.docProtected) && !attrs.model3d) {
    const image = inlineImage(attrs, cell)
    if (over) chain.insertContent(image).run()
    else insertInline(editor, image, chain)
    return
  }
  const { from, to } = editor.state.selection
  const picture = {
    type: 'docProtected',
    attrs: { docxIndex: null, blockType: 'image', ...attrs },
  }
  insertBlock(editor, picture, over && !cell ? { from, to } : undefined, chain)
}

/** the width a cell has for a picture; 0 or less when it is not known */
export function cellRoom(cell: PmNode | null): number {
  const columns = (cell?.attrs.colwidth as number[] | null) ?? []
  // Word's cell margins: 108 twips on each side
  return columns.reduce((sum, width) => sum + width, 0) - 15
}

/** a new picture in a line, no wider than its cell */
function inlineImage(attrs: Record<string, unknown>, cell: PmNode | null): JSONContent {
  const room = cellRoom(cell)
  const [width, height] = [Number(attrs.imageWidthPx), Number(attrs.imageHeightPx)]
  const scale = room > 0 ? Math.min(1, room / width) : 1
  const widthPx = Math.max(1, Math.round(width * scale))
  const heightPx = Math.max(1, Math.round(height * scale))
  return {
    type: 'docInlineImage',
    attrs: {
      dataUrl: attrs.imageDataUrl,
      widthPx,
      heightPx,
      replace: attrs.genImage,
      // the Picture tab edits a drawing; the save writes an SVG only into a drawing of its own
      xml: attrs.imageSvg ? '' : newRunPictureXml({ widthPx, heightPx }),
    },
  }
}
