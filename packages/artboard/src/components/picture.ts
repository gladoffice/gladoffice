// SPDX-License-Identifier: Apache-2.0
// A picture file the user picks for a page background or a shape's fill
// (docs/spec/editors.md, Format Background; Picture and texture fill).
import { t } from '../i18n'
import type { BackgroundImage } from '../types'
import { toast } from './overlays.svelte'

/** the picture types a file input offers */
export const PICTURE_TYPES = 'image/png,image/jpeg,image/gif,image/webp,image/bmp,image/svg+xml'

/** The picked picture as a data URL; null for no file, or (with a toast) for another kind. */
export async function readPicture(file: File | undefined): Promise<string | null> {
  if (!file) return null
  if (!PICTURE_TYPES.split(',').includes(file.type)) {
    toast(t('That file is not a picture'))
    return null
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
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
