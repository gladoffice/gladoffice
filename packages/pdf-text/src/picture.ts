// SPDX-License-Identifier: Apache-2.0
/**
 * The picture under a page's text: modern-screenshot's foreignObject SVG of the page as
 * a JPEG, on white paper in either theme (document content, not chrome).
 */

/**
 * `svg` (modern-screenshot's `domToForeignObjectSvg` of `page`, its text already hidden
 * by `readWords`) as a JPEG at `scale` times the page's CSS size. The SVG is decoded in
 * this module's document, never in the page's own: WebKit never fires `load` for an
 * image made in a frame without scripts (Sheets lays its pages out in a sandboxed
 * frame), so modern-screenshot's own rasterising (`domToJpeg`, `domToSvg`) waits out
 * its 30-second timeout on every page there.
 */
export async function pagePicture(
  page: HTMLElement,
  svg: SVGElement,
  scale = 2,
): Promise<Uint8Array> {
  const { width, height } = page.getBoundingClientRect()
  const markup = new XMLSerializer()
    .serializeToString(svg)
    // characters XML does not allow (modern-screenshot's own clean-up)
    // eslint-disable-next-line no-control-regex -- matching control characters is the point
    .replace(/[\u0000-\u0008\v\f\u000E-\u001F\uD800-\uDFFF￾￿]/gu, '')
  const image = new Image()
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(width * scale)
  canvas.height = Math.ceil(height * scale)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('The page picture could not be drawn.')
  const draw = () => {
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return fingerprint(context.getImageData(0, 0, canvas.width, canvas.height).data)
  }
  // The picture's web fonts load only once it is first drawn, and until then its text
  // lays out in a fallback face (underlines and highlights in the wrong place): draw
  // again until two drawings agree.
  let previous = draw()
  for (const wait of [0, 16, 50, 100, 250, 500]) {
    await new Promise((resolve) => setTimeout(resolve, wait))
    const next = draw()
    if (next === previous) break
    previous = next
  }
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', 0.92),
  )
  if (!blob) throw new Error('The page picture could not be encoded.')
  return new Uint8Array(await blob.arrayBuffer())
}

/** A cheap hash of RGBA pixels. */
function fingerprint(pixels: Uint8ClampedArray): number {
  const words = new Uint32Array(pixels.buffer, pixels.byteOffset, pixels.byteLength >> 2)
  let hash = 0
  for (let i = 0; i < words.length; i++) hash = (Math.imul(hash, 31) + words[i]!) | 0
  return hash
}
