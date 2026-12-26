// SPDX-License-Identifier: Apache-2.0
// A picture file the user picks for a page background or a shape's fill
// (docs/spec/editors.md, Format Background; Picture and texture fill).
import { blobToDataUrl } from '@gladoffice/platform/base64'
import { t } from '../i18n'
import type { BackgroundImage } from '../types'
import { editor } from '../store/editorStore.svelte'
import { toast } from './overlays.svelte'

/** the picture types a file input offers */
export const PICTURE_TYPES = 'image/png,image/jpeg,image/gif,image/webp,image/bmp,image/svg+xml'

/** The picked picture as a data URL; null for no file, or (with a toast) for another kind. */
export async function readPicture(file: File | undefined): Promise<string | null> {
  if (!file) return null
  if (!PICTURE_TYPES.split(',').includes(file.type)) {
    toast(t('That file is not an image'))
    return null
  }
  return blobToDataUrl(file)
}

/** Ask for a picture file (the browser's file dialog) and hand over its data URL. */
export function pickPicture(onPicked: (src: string) => void): void {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = PICTURE_TYPES
  input.onchange = () => void readPicture(input.files?.[0]).then((src) => src && onPicked(src))
  input.click()
}

/** one tile at the picture's own size (a page px a picture px) */
export const naturalTile = (src: string) =>
  new Promise<BackgroundImage['tile']>((resolve) => {
    const img = new Image()
    img.onload = () =>
      resolve(
        img.naturalWidth && img.naturalHeight
          ? { width: img.naturalWidth, height: img.naturalHeight }
          : undefined,
      )
    img.onerror = () => resolve(undefined)
    img.src = src
  })

/**
 * The picture as the page's background picture (Format Background's Insert image): the
 * current mode (a tile at the picture's own size; Fill for a first picture) and
 * transparency kept; one undo step.
 */
export async function setBackgroundPicture(file: File | undefined): Promise<void> {
  ;(await backgroundPictureStep(file))?.()
}

/**
 * The picture read (and its tile measured when the page tiles its background), changing
 * nothing; then the synchronous step that sets it as above on the page it was started on (the
 * page shown when that is gone). The step answers false when the page took up tiling meanwhile
 * (no tile measured): nothing changes. Null for no picture.
 */
export async function backgroundPictureStep(
  file: File | undefined,
  page = editor.page.id,
): Promise<(() => boolean) | null> {
  const background = () => editor.doc.pages[editor.landing(page)]!.backgroundImage
  const src = await readPicture(file)
  if (!src) return null
  const measured = background()?.mode === 'tile'
  const tile = measured ? await naturalTile(src) : undefined
  return () => {
    const image = background()
    const mode = image?.mode ?? 'fill'
    if (mode === 'tile' && !measured) return false
    const next = {
      src,
      mode,
      ...(mode === 'tile' ? { tile } : {}),
      ...(image?.transparency ? { transparency: image.transparency } : {}),
    }
    editor.setPageBackgroundImage(next, editor.landing(page))
    return true
  }
}
