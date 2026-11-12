// SPDX-License-Identifier: Apache-2.0
/**
 * Insert › 3D model and Replace model (docs/spec/scene3d-embed.md, Insert and properties):
 * a glb, gltf (self-contained), obj or stl file read by core's `loadModel`; a GLB is kept
 * as it is, the others are written as GLB. Loaded on use.
 */
import { Box3, Sphere } from 'three'
import { disposeObject, loadModel, saveModel } from '@gladoffice/scene3d-core/io'
import { toBase64 } from '@gladoffice/platform/base64'
import type { Model3dElement } from '../types'
import { createModel3d, fitCamera, MODEL3D_MIME } from './camera'
import { renderPoster } from './poster'

/** A model file as a GLB data URL and its bounding sphere; throws when core cannot read it. */
export async function readModelFile(
  file: File,
): Promise<{ src: string; bounds: Model3dElement['bounds'] }> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const { object } = await loadModel(bytes, file.name)
  try {
    const glb = /\.glb$/i.test(file.name) ? bytes : await saveModel(object, 'glb')
    const box = new Box3().setFromObject(object)
    const sphere = box.isEmpty() ? null : box.getBoundingSphere(new Sphere())
    return {
      src: `data:${MODEL3D_MIME};base64,${toBase64(glb)}`,
      bounds: sphere
        ? { center: sphere.center.toArray(), radius: sphere.radius || 1 }
        : { center: [0, 0, 0], radius: 1 },
    }
  } finally {
    disposeObject(object)
  }
}

/** with its poster drawn, when this browser can draw it */
async function withPoster(el: Model3dElement): Promise<Model3dElement> {
  const drawn = await renderPoster(el).catch(() => null)
  return drawn ? { ...el, ...drawn } : el
}

/** A new 3D model element from a file, centred on a page, 40 % of its width at most (4:3). */
export async function model3dFromFile(
  file: File,
  page: { width: number; height: number },
  scale = 1,
): Promise<Model3dElement> {
  const { src, bounds } = await readModelFile(file)
  const width = Math.round(Math.min(page.width * 0.4, 640 * scale))
  const height = Math.round((width * 3) / 4)
  return withPoster(
    createModel3d({
      src,
      bounds,
      x: Math.round((page.width - width) / 2),
      y: Math.round((page.height - height) / 2),
      width,
      height,
      name: file.name.replace(/\.[^.]+$/, ''),
    }),
  )
}

/** `el` with another model: framed again from three-quarter, its poster drawn again */
export async function replacedModel(el: Model3dElement, file: File): Promise<Model3dElement> {
  const { src, bounds } = await readModelFile(file)
  const next: Model3dElement = {
    ...el,
    src,
    bounds,
    camera: fitCamera(bounds, el.width / el.height),
  }
  delete next.poster
  delete next.posterOf
  // another model: the PowerPoint transform of the old one no longer applies
  delete next.matrix
  return withPoster(next)
}
