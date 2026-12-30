// SPDX-License-Identifier: Apache-2.0
// The canvas's drops: the element a panel item makes, which dropped files are pictures,
// and a picture or Lottie file imported with the could-not-import toast (CanvasViewport's
// drop handler).
import { importImageFile, importLottieFile } from '../../export/images'
import { isSvgFile } from '../../media/artwork'
import { t } from '../../i18n'
import type { CanvasElement, TextElement } from '../../types'
import { createImage, createShape, createText } from '../../utils/factory'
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

/** the element moved so that its middle is where the file was dropped */
export const centredOn = <T extends CanvasElement>(el: T, at: { x: number; y: number }): T =>
  Object.assign(el, {
    x: Math.round(at.x - el.width / 2),
    y: Math.round(at.y - el.height / 2),
  })

/** a new picture element: a dropped one centred on `point`, a pasted one near the corner */
export function newPicture(
  { src, aspect }: { src: string; aspect: number },
  point?: { x: number; y: number },
) {
  const width = 480
  const height = width / aspect
  const at = point ? { x: point.x - width / 2, y: point.y - height / 2 } : { x: 120, y: 120 }
  return createImage({ src, naturalAspect: aspect, ...at, width, height })
}

/** what a panel item dragged onto the canvas carries (`dragPayload`, ../panels/dragData) */
export type PanelItem =
  | { kind: 'shape'; shapeId: string }
  | { kind: 'text'; props?: Partial<TextElement> }
  | { kind: 'image'; src: string; aspect: number }

/** the new element a panel item makes, centred near the drop point; null for another kind */
export function panelItemElement(
  data: PanelItem,
  point: { x: number; y: number },
): CanvasElement | null {
  if (data.kind === 'shape')
    return createShape({ shapeId: data.shapeId, x: point.x - 100, y: point.y - 100 })
  if (data.kind === 'text') return createText({ ...data.props, x: point.x - 150, y: point.y - 20 })
  if (data.kind === 'image')
    return createImage({
      src: data.src,
      naturalAspect: data.aspect,
      x: point.x - 200,
      y: point.y - 150,
    })
  return null
}
