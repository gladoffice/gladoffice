// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Editor } from '@tiptap/core'
import { fromBase64, toBase64 } from '@gladoffice/platform/base64'
import { hostCapability } from '../../host'
import type { AgentToolCall } from '../../shared/ipc'
import { t } from '../../i18n/locale'
import { blockNumber } from '../block-numbers'
import { pictureBlock, resolveCrop } from '../picture-tools'
import { cropImageDataUrl, loadImage, replacedPictureAttrs } from '../../editor/image-actions'
import { setPictureAttrs } from '../../editor/run-picture'
import {
  insertPosition,
  pictureNode,
  resolveFloat,
  resolvePictureWatermark,
  type FloatSpec,
} from '../floating-ops'
import type { AiDocExtras, ToolExecution } from '../tools'
import { fail, markDocSeen, editedExternally, STALE_DOC_ERROR, imageSizeOf } from './tool-helpers'

/** Async tools: insert a web image or picture. */
export async function executeAsyncTool(
  editor: Editor,
  call: AgentToolCall,
  signal?: AbortSignal,
): Promise<ToolExecution> {
  switch (call.name) {
    case 'insert_picture':
      return insertPicture(editor, call, signal)
    case 'replace_picture':
      return replacePicture(editor, call, signal)
    case 'crop_picture':
      return cropPicture(editor, call, signal)
    case 'insert_image': {
      const url = String(call.input.url ?? '')
      if (!/^https?:\/\//.test(url)) return fail(t('aiSumInsertImage'), 'invalid url')
      return insertImageFromUrl(editor, url, Number(call.input.maxWidthPx) || 480, signal, {
        failLabel: t('aiSumInsertImage'),
        doneLabel: t('aiSumInsertWebImage'),
        blockLabel: 'Image (web)',
      })
    }
    default:
      return fail(t('aiSumUnknownTool'), call.name)
  }
}

/** magic-byte sniff: the fetch handler's content-type mapping defaults unknown
 *  types to jpeg, and a webp/svg mislabeled as jpeg breaks the exported docx */
export function sniffImageMime(base64: string): 'image/png' | 'image/jpeg' | 'image/gif' | null {
  let head: string
  try {
    head = atob(base64.slice(0, 12))
  } catch {
    return null
  }
  if (head.startsWith('\x89PNG')) return 'image/png'
  if (head.startsWith('GIF8')) return 'image/gif'
  if (head.charCodeAt(0) === 0xff && head.charCodeAt(1) === 0xd8) return 'image/jpeg'
  return null
}

/** set_watermark with an image: download / decode, then hand the measured bytes to the store */
export async function setPictureWatermark(
  editor: Editor,
  call: AgentToolCall,
  signal: AbortSignal | undefined,
  extras: AiDocExtras | undefined,
): Promise<ToolExecution> {
  const summary = t('aiSumSetWatermark')
  if (!extras?.watermark) return fail(summary, 'the watermark is not available here')
  const url = String(call.input.image).trim()
  if (!/^https?:\/\/|^data:image\//.test(url))
    return fail(summary, 'image must be an http(s) or data: image URL')
  const fetched = url.startsWith('data:')
    ? { base64: url.slice(url.indexOf(',') + 1) }
    : await hostCapability(editor, 'fetchImage')(url)
  if (signal?.aborted) return fail(summary, 'stopped by the user; the watermark was not set')
  if (!fetched) return fail(summary, 'download failed (the image may not be accessible)')
  const mime = sniffImageMime(fetched.base64)
  if (!mime) return fail(summary, 'unsupported image format (only png/jpg/gif can be embedded)')
  let natural: { width: number; height: number }
  try {
    natural = await imageSizeOf(`data:${mime};base64,${fetched.base64}`)
  } catch {
    return fail(summary, 'the image could not be decoded')
  }
  const resolved = resolvePictureWatermark(call.input, {
    base64: fetched.base64,
    mime,
    widthPx: natural.width,
    heightPx: natural.height,
  })
  if ('error' in resolved) return fail(summary, resolved.error)
  const error = extras.watermark.set(resolved.spec)
  if (error) return fail(summary, error)
  return {
    output: `Picture watermark set (${natural.width}x${natural.height}px source).`,
    mutated: false, // header part state, written on save
    summary,
  }
}

/** The bytes, type and natural size of a picture URL (data:, or http(s) through the host), or why not. */
async function pictureBytes(
  editor: Editor,
  url: string,
  signal: AbortSignal | undefined,
  notDone: string,
): Promise<
  | {
      base64: string
      mime: 'image/png' | 'image/jpeg' | 'image/gif'
      natural: { width: number; height: number }
    }
  | { error: string }
> {
  const fetched = url.startsWith('data:')
    ? { base64: url.slice(url.indexOf(',') + 1) }
    : await hostCapability(editor, 'fetchImage')(url)
  if (signal?.aborted) return { error: `stopped by the user; ${notDone}` }
  if (!fetched) return { error: 'download failed (the image may not be accessible)' }
  const mime = sniffImageMime(fetched.base64)
  if (!mime) return { error: 'unsupported image format (only png/jpg/gif can be embedded)' }
  let natural: { width: number; height: number }
  try {
    natural = await imageSizeOf(`data:${mime};base64,${fetched.base64}`)
  } catch {
    return { error: 'the image could not be decoded' }
  }
  if (signal?.aborted) return { error: `stopped by the user; ${notDone}` }
  return { base64: fetched.base64, mime, natural }
}

type Picture = Extract<Awaited<ReturnType<typeof pictureBytes>>, { base64: string }>

/**
 * The picture drawn again at twice its displayed size when it is larger than that
 * (docs/spec/architecture.md, Office compatibility on save, pictures); null to keep it.
 */
async function fittedPicture(
  picture: Picture,
  shown: { width: number; height: number },
): Promise<Picture | null> {
  const jpeg = picture.mime === 'image/jpeg'
  // the Exif reader is in the lazy hidden-data chunk: loaded for a JPEG only
  const [{ browserConvertPicture, pictureFit }, exif] = await Promise.all([
    import('@gladoffice/ooxml-repair'),
    jpeg ? import('@gladoffice/ooxml-repair/jpeg') : null,
  ])
  const bytes = fromBase64(picture.base64)
  // a JPEG turned by its Exif orientation is drawn too, small or not: the bitmap is turned,
  // and not every reader of the Word file applies the orientation
  const turned = !!exif && exif.jpegOrientation(bytes) > 1
  const fit = pictureFit(picture.natural, shown) ?? (turned ? picture.natural : null)
  const out = fit && (await browserConvertPicture()?.(bytes, picture.mime, 'scan', fit))
  if (!out) return null
  const mime = out[0] === 0xff ? 'image/jpeg' : 'image/png'
  const base64 = toBase64(out)
  const natural = await imageSizeOf(`data:${mime};base64,${base64}`).catch(() => null)
  return natural ? { base64, mime, natural } : null
}

/** set_header_footer's `image` URL read into the `picture` the call then adds (hf-access.ts) */
export async function headerFooterPicture(
  editor: Editor,
  call: AgentToolCall,
  signal: AbortSignal | undefined,
): Promise<{ input: Record<string, unknown> } | { error: string }> {
  const { image, ...input } = call.input
  const url = String(image).trim()
  if (!/^https?:\/\/|^data:image\//.test(url))
    return { error: 'image must be an http(s) or data: image URL' }
  const bytes = await pictureBytes(editor, url, signal, 'the picture was not added')
  if ('error' in bytes) return bytes
  const { base64, mime, natural } = bytes
  const picture = { base64, mime, widthPx: natural.width, heightPx: natural.height }
  return { input: { ...input, picture } }
}

/** insert_picture: sized, optionally floating picture after a block */
async function insertPicture(
  editor: Editor,
  call: AgentToolCall,
  signal: AbortSignal | undefined,
): Promise<ToolExecution> {
  const summary = t('aiSumInsertPicture')
  const url = String(call.input.url ?? '')
  if (!/^https?:\/\/|^data:image\//.test(url))
    return fail(summary, 'url must be an http(s) or data: image URL')
  let float: FloatSpec | undefined
  if (call.input.float !== undefined) {
    const r = resolveFloat(call.input.float)
    if ('error' in r) return fail(summary, r.error)
    float = r.float
  }
  const at = insertPosition(editor, call.input.afterBlockIndex)
  if ('error' in at) return fail(summary, at.error)
  const fetched = await pictureBytes(editor, url, signal, 'the picture was not inserted')
  if ('error' in fetched) return fail(summary, fetched.error)
  const build = (picture: typeof fetched, sized?: { width: string; height: string }) =>
    pictureNode({
      base64: picture.base64,
      mime: picture.mime,
      naturalWidth: picture.natural.width,
      naturalHeight: picture.natural.height,
      width: call.input.width,
      height: call.input.height,
      float,
      ...(typeof call.input.altText === 'string' ? { altText: call.input.altText } : {}),
      // an SVG library asset's own SVG, set by the host from the library (never the model's)
      ...(typeof call.input.svg === 'string' ? { svg: call.input.svg } : {}),
      ...sized,
    })
  let built = build(fetched)
  if ('error' in built) return fail(summary, built.error)
  // an SVG asset's fallback stays as drawn; a GIF may move
  if (typeof call.input.svg !== 'string' && fetched.mime !== 'image/gif') {
    const fitted = await fittedPicture(fetched, { width: built.widthPx, height: built.heightPx })
    if (signal?.aborted) return fail(summary, 'stopped by the user; the picture was not inserted')
    if (fitted) {
      built = build(fitted, { width: `${built.widthPx}px`, height: `${built.heightPx}px` })
      if ('error' in built) return fail(summary, built.error)
    }
  }
  if (editedExternally(editor)) return fail(summary, STALE_DOC_ERROR)
  const pos = insertPosition(editor, call.input.afterBlockIndex)
  if ('error' in pos) return fail(summary, pos.error)
  editor.chain().insertContentAt(pos.pos, built.node).run()
  markDocSeen(editor)
  return {
    output: `Inserted the ${float ? 'floating ' : ''}picture (${built.widthPx}x${built.heightPx}px) after block ${blockNumber(editor.state.doc, at.after)}.`,
    mutated: true,
    summary,
  }
}

/** replace_picture: new bytes into an existing picture, as Picture › Change Picture */
async function replacePicture(
  editor: Editor,
  call: AgentToolCall,
  signal: AbortSignal | undefined,
): Promise<ToolExecution> {
  const summary = t('aiSumReplacePicture')
  const url = String(call.input.url ?? '')
  if (!/^https?:\/\/|^data:image\//.test(url))
    return fail(summary, 'url must be an http(s) or data: image URL')
  const target = pictureBlock(editor.state.doc, call.input.blockIndex, call.input.pictureIndex)
  if ('error' in target) return fail(summary, target.error)
  const fetched = await pictureBytes(editor, url, signal, 'the picture was not replaced')
  if ('error' in fetched) return fail(summary, fetched.error)
  return writePicture(editor, call, summary, (attrs) =>
    replacedPictureAttrs(attrs, fetched, fetched.natural),
  )
}

/** crop_picture: the Crop dialog's raster crop of an existing picture */
async function cropPicture(
  editor: Editor,
  call: AgentToolCall,
  signal: AbortSignal | undefined,
): Promise<ToolExecution> {
  const summary = t('aiSumCropPicture')
  const target = pictureBlock(editor.state.doc, call.input.blockIndex, call.input.pictureIndex)
  if ('error' in target) return fail(summary, target.error)
  const resolved = resolveCrop(call.input)
  if ('error' in resolved) return fail(summary, resolved.error)
  const source = target.attrs.imageDataUrl
  if (typeof source !== 'string' || !/^data:image\/(png|jpeg|gif);base64,/.test(source))
    return fail(
      summary,
      `the image of block ${blockNumber(editor.state.doc, Number(call.input.blockIndex))} cannot be cropped here`,
    )
  let cropped: string
  try {
    cropped = cropImageDataUrl(await loadImage(source), resolved.crop, source)
  } catch {
    return fail(summary, 'the picture could not be cropped')
  }
  const fetched = await pictureBytes(editor, cropped, signal, 'the picture was not cropped')
  if ('error' in fetched) return fail(summary, fetched.error)
  return writePicture(editor, call, summary, (attrs) =>
    replacedPictureAttrs(attrs, fetched, fetched.natural),
  )
}

/** Install new picture attrs after asynchronous preparation, unless the document moved on. */
function writePicture(
  editor: Editor,
  call: AgentToolCall,
  summary: string,
  attrsOf: (attrs: Record<string, unknown>) => Record<string, unknown>,
): ToolExecution {
  if (editedExternally(editor)) return fail(summary, STALE_DOC_ERROR)
  const { blockIndex, pictureIndex } = call.input
  const target = pictureBlock(editor.state.doc, blockIndex, pictureIndex)
  if ('error' in target) return fail(summary, target.error)
  const attrs = attrsOf(target.attrs)
  editor.view.dispatch(setPictureAttrs(editor.state.tr, target.pos, target.node, attrs))
  markDocSeen(editor)
  return {
    output: `Updated the picture in block ${blockNumber(editor.state.doc, Number(blockIndex))} (now ${attrs.imageWidthPx}x${attrs.imageHeightPx}px).`,
    mutated: true,
    summary,
  }
}

/** download a direct image URL and insert it at the cursor as a protected image block */
async function insertImageFromUrl(
  editor: Editor,
  url: string,
  maxW: number,
  signal: AbortSignal | undefined,
  labels: { failLabel: string; doneLabel: string; blockLabel: string },
): Promise<ToolExecution> {
  const fetched = await hostCapability(editor, 'fetchImage')(url)
  // never write after the user hit stop (the download may resolve long after the abort)
  if (signal?.aborted)
    return fail(labels.failLabel, 'stopped by the user; the image was not inserted')
  if (!fetched) return fail(labels.failLabel, 'download failed (the image may not be accessible)')
  const mime = sniffImageMime(fetched.base64)
  if (!mime) {
    return fail(
      labels.failLabel,
      'unsupported image format (only png/jpg/gif can be embedded) — pick a different image',
    )
  }
  try {
    let picture: Picture = {
      base64: fetched.base64,
      mime,
      natural: await imageSizeOf(`data:${mime};base64,${fetched.base64}`),
    }
    if (signal?.aborted)
      return fail(labels.failLabel, 'stopped by the user; the image was not inserted')
    const scale = Math.min(1, maxW / picture.natural.width)
    const w = Math.round(picture.natural.width * scale)
    const h = Math.round(picture.natural.height * scale)
    // the same fit as insert_picture (docs/spec/architecture.md, Office compatibility on save)
    if (mime !== 'image/gif') {
      picture = (await fittedPicture(picture, { width: w, height: h })) ?? picture
      if (signal?.aborted)
        return fail(labels.failLabel, 'stopped by the user; the image was not inserted')
    }
    const dataUrl = `data:${picture.mime};base64,${picture.base64}`
    // The download can take long: user edits made meanwhile must keep the
    // freshness baseline stale, so only our own insertion may mark the doc
    // seen. Checked right before the write — there is no async gap after.
    const userEditedDuringFetch = editedExternally(editor)
    editor
      .chain()
      .focus()
      .insertContent({
        type: 'docProtected',
        attrs: {
          docxIndex: null,
          blockType: 'image',
          label: labels.blockLabel,
          imageDataUrl: dataUrl,
          imageWidthPx: w,
          imageHeightPx: h,
          genImage: { base64: picture.base64, mime: picture.mime, widthPx: w, heightPx: h },
        },
      })
      .run()
    if (!userEditedDuringFetch) markDocSeen(editor)
    return {
      output: `Inserted the image (${w}×${h}px).`,
      mutated: true,
      summary: labels.doneLabel,
    }
  } catch {
    return fail(labels.failLabel, 'the image could not be decoded')
  }
}
