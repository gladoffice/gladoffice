// SPDX-License-Identifier: Apache-2.0
// The canvas's dropped files: which are pictures, and a picture or Lottie file imported
// with the could-not-import toast (CanvasViewport's drop handler).
import { importImageFile, importLottieFile } from '../../export/images'
import { isSvgFile } from '../../media/artwork'
import { t } from '../../i18n'
import { errorToast, toast } from '../overlays.svelte'

/** a picture file: an image type, or an SVG known by its name */
export const isPicture = (file: File) => file.type.startsWith('image/') || isSvgFile(file)

/** the file as a picture, or null after the could-not-import toast */
export const pictureOf = async (file: File) => {
  try {
    return await importImageFile(file)
  } catch (error) {
    errorToast(t('Could not import {name}', { name: file.name }), error)
    return null
  }
}

/**
 * a `.json` file as a Lottie animation's picture (docs/spec/svg-editor.md, Lottie): null
 * when it is none, false after the could-not-import toast; what the import left out is
 * told once
 */
export const lottieOf = async (file: File) => {
  try {
    const picture = await importLottieFile(file)
    if (picture?.warnings)
      toast(t('Some parts of {name} could not be imported.', { name: file.name }))
    return picture
  } catch (error) {
    errorToast(t('Could not import {name}', { name: file.name }), error)
    return false
  }
}
