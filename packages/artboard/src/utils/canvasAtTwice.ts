// SPDX-License-Identifier: Apache-2.0

/**
 * A picture (an SVG among them) drawn on a canvas at twice its size in CSS px: its own,
 * or `size`. For pictures that must become PNG (equations, SVG in PowerPoint).
 */
export async function canvasAtTwice(
  src: string,
  size?: { width: number; height: number },
): Promise<HTMLCanvasElement> {
  const image = new Image()
  image.src = src
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, (size?.width ?? (image.naturalWidth || 512)) * 2)
  canvas.height = Math.max(1, (size?.height ?? (image.naturalHeight || 512)) * 2)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('no 2d canvas')
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas
}
