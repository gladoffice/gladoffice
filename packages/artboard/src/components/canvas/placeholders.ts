// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import { editor, findElement } from '../../store/editorStore.svelte'
import { importImageFile, pickFile } from '../../export/images'
import { t } from '../../i18n'
import { errorToast } from '../overlays.svelte'
import { refuseMedia } from '../import-media'
import type { CanvasElement, ImageElement } from '../../types'
import { mediaFromFile, mediaTypeOf, UnplayableVideoError } from '../../media/import'
import { becomeVideo, isSlot, type VideoSource } from '../../media/slot'
import { mediaAccept } from '../../media/media'
import { libraryAssetText } from '../../media/artwork'
import { createImage } from '../../utils/factory'
import { pixelScale } from '../../utils/pixel-art'
import { insertElements, pictureWidth, startedHere } from '../actions'
import { centredOn, newPicture } from './dropFiles'

type Point = { x: number; y: number }

/** marker type on internal image drags (payload data is unreadable during dragover) */
export const IMAGE_DRAG_MIME = 'application/x-gladoffice-artboard-image'

/**
 * An image element with no picture yet, or a slot holding a sample: the frames templates
 * leave for the user's photos and clips (docs/spec/video.md, 11, Slots)
 */
export function isImagePlaceholder(el: CanvasElement | undefined | null): el is ImageElement {
  return !!el && el.type === 'image' && (!el.src || isSlot(el)) && !el.locked
}

/** The placeholder image the user can fill right now: the single selected one, if any. */
export function selectedPlaceholderId(): string | null {
  if (editor.selection.length !== 1) return null
  const el = findElement(editor.page, editor.selection[0])
  return isImagePlaceholder(el) ? el.id : null
}

/** Where a picture that takes time to read is started: the page, and the empty frame selected */
export const pictureStart = () => ({ ...startedHere(), frame: selectedPlaceholderId() })
export type PictureStart = ReturnType<typeof pictureStart>

/** the frame a picture was started for, while it is there and empty */
export function startedFrame({ page, frame }: PictureStart): ImageElement | undefined {
  const el = frame ? findElement(editor.doc.pages[editor.landing(page)]!, frame) : undefined
  return isImagePlaceholder(el) ? el : undefined
}

/**
 * A picture placed as an upload is (docs/spec/editors.md, Uploads): into the selected empty
 * placeholder, else as a new picture element at a picture's width on the visible page,
 * selected; one undo step.
 */
export function placePicture(src: string, aspect: number, from = pictureStart()): void {
  const frame = startedFrame(from)
  if (frame) return editor.setImageSource([frame.id], src, aspect)
  const width = pictureWidth()
  const height = Math.round(width / (aspect || 1))
  insertElements([createImage({ src, naturalAspect: aspect, width, height })], { from })
}

/**
 * A pixel-art picture of `width` × `height` px placed as a picture is, at a whole multiple of
 * its size, drawn with nearest-neighbour pixels (docs/spec/editors/design-styles.md, Pixel-art
 * pictures): 4×, or the largest that fits the selected empty frame, centred in it; one undo step.
 */
export function placePixelPicture(
  src: string,
  width: number,
  height: number,
  from = pictureStart(),
): void {
  const grid = { width, height }
  const box = startedFrame(from)
  if (!box) {
    const k = pixelScale(grid)
    const el = createImage({ src, naturalAspect: width / height, pixelated: true })
    return insertElements([Object.assign(el, { width: k * width, height: k * height })], { from })
  }
  const k = pixelScale(grid, box)
  const [w, h] = [k * width, k * height]
  const at = { x: box.x + (box.width - w) / 2, y: box.y + (box.height - h) / 2 }
  // the frame takes the picture's whole-multiple size in the same undo step
  editor.beginGesture()
  editor.setImageSource([box.id], src, width / height)
  const fit = { ...at, width: w, height: h, pixelated: true }
  editor.updateElements([box.id], fit)
  editor.endGesture()
}

/** the empty frame made a video element in place, in one undo step (video.md, 11, Slots) */
export function fillWithVideo(id: string, video: VideoSource): void {
  const at = editor.pageOf([id])
  editor.mapApart((d) => {
    const el = findElement(d.pages[at]!, id)
    if (el?.type === 'image') becomeVideo(el, video)
  })
}

/** The empty frame filled with the file: a picture goes in, a video makes it a video. One whose
 * frame is gone or filled by then is a new element, centred on `at` when it was dropped. */
export async function fillImageFromFile(
  id: string,
  file: File | Blob,
  at?: Point,
  start = pictureStart(),
): Promise<void> {
  const from = { ...start, frame: id }
  if (file instanceof File && mediaTypeOf(file)?.kind === 'video') {
    const video = await mediaFromFile(file, editor.doc.width)
    if (!video) throw new UnplayableVideoError(file.name)
    // a file with sound and no picture cannot fill a picture frame
    if (video.kind !== 'video') throw new Error(`${file.name} has no picture`)
    if (startedFrame(from)) return fillWithVideo(id, video)
    if (at) return editor.addLate([centredOn(video, at)], from.page)
    return insertElements([video], { from })
  }
  if (await placeAssetFile(file, { at }, from)) return
  const picture = await importImageFile(file)
  editor.apart(() =>
    startedFrame(from)
      ? editor.setImageSource([id], picture.src, picture.aspect)
      : editor.addLate([newPicture(picture, at)], from.page),
  )
}

/**
 * A library-format SVG asset file put in as native elements (docs/spec/svg-asset-library.md,
 * 11): into the placeholder, else at the point; false for any other file. A file it cannot
 * read is told in a toast. The converter loads only here.
 */
export async function placeAssetFile(
  file: File | Blob,
  where: { placeholderId?: string | null; at?: { x: number; y: number }; pack?: string },
  from = pictureStart(),
): Promise<boolean> {
  const text = await libraryAssetText(file)
  if (!text) return false
  try {
    const { placeAssetMarkup } = await import('../../media/svgAssets')
    placeAssetMarkup(text, where, from)
  } catch (error) {
    errorToast(t('Could not import {name}', { name: (file as File).name ?? '' }), error)
  }
  return true
}

/** the placeholder filled with the file; false after the could-not-import toast */
export async function fillPlaceholder(
  id: string,
  file: File,
  at?: Point,
  start?: PictureStart,
): Promise<boolean> {
  try {
    await fillImageFromFile(id, file, at, start)
    return true
  } catch (error) {
    // a clip that cannot be played says so, with the Linux desktop app's install advice
    if (error instanceof UnplayableVideoError) refuseMedia(file, true)
    else errorToast(t('Could not import {name}', { name: file.name }), error)
    return false
  }
}

/**
 * the image elements' picture replaced with the file (Replace image, a placeholder's
 * picker); false after the could-not-import toast (docs/spec/svg-editor.md, Placing)
 */
export async function replaceImageFromFile(ids: string[], file: File): Promise<boolean> {
  try {
    const { src, aspect } = await importImageFile(file)
    editor.apart(() => editor.setImageSource(ids, src, aspect))
    return true
  } catch (error) {
    errorToast(t('Could not import {name}', { name: file.name }), error)
    return false
  }
}

/** a placeholder's file chooser: pictures, and videos too for a slot (video.md, 11, Slots) */
export async function pickAndFillImage(id: string): Promise<void> {
  const slot = isSlot(findElement(editor.page, id))
  const file = await pickFile(slot ? `image/*,${mediaAccept('video')}` : undefined)
  if (file) await (slot ? fillPlaceholder(id, file) : replaceImageFromFile([id], file))
}
