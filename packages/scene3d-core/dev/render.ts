// SPDX-License-Identifier: Apache-2.0
/**
 * Render harness: `window.renderCube(options)` renders a default-like scene (a cube on the
 * floor, no lights, no camera) with `renderPicture` and returns the picture's size and
 * a few pixels, for a real-WebGL check without the app build.
 */
import { BoxGeometry, Mesh, MeshStandardMaterial, Scene } from 'three'
import { renderPicture, type RenderOptions } from '../src/render'

const scene = new Scene()
const cube = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ color: '#4a90d9' }))
cube.position.y = 0.5
scene.add(cube)

async function renderCube(options: RenderOptions) {
  const picture = await renderPicture({ root: scene }, options)
  const blob = new Blob([picture.bytes as BlobPart], { type: picture.mimeType })
  const bitmap = await createImageBitmap(blob)
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  const context = canvas.getContext('2d')!
  context.drawImage(bitmap, 0, 0)
  const pixel = (x: number, y: number) => [...context.getImageData(x, y, 1, 1).data]
  const image = document.querySelector<HTMLImageElement>('#picture')!
  image.src = URL.createObjectURL(blob)
  return {
    mimeType: picture.mimeType,
    bytes: picture.bytes.length,
    signature: [...picture.bytes.slice(0, 4)],
    width: bitmap.width,
    height: bitmap.height,
    centre: pixel(bitmap.width >> 1, bitmap.height >> 1),
    corner: pixel(1, 1),
    untouched: scene.children.length === 1 && !cube.castShadow,
  }
}

Object.assign(globalThis, { renderCube })
