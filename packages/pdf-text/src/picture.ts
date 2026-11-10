// SPDX-License-Identifier: Apache-2.0
/**
 * The picture under a page's text: modern-screenshot's foreignObject SVG of the page as
 * a JPEG, on white paper in either theme (document content, not chrome).
 */

/**
 * `svg` (a foreignObject SVG of `page`, or its markup, with the text `readWords` read
 * hidden) as a JPEG at `scale` times the page's CSS size (`page`, or its size). The
 * SVG is decoded in
 * this module's document, never in the page's own: WebKit never fires `load` for an
 * image made in a frame without scripts (Sheets lays its pages out in a sandboxed
 * frame), so modern-screenshot's own rasterising (`domToJpeg`, `domToSvg`) waits out
 * its 30-second timeout on every page there.
 */
export async function pagePicture(
  page: HTMLElement | { width: number; height: number },
  svg: SVGElement | string,
  scale = 2,
): Promise<Uint8Array> {
  const { width, height } = 'getBoundingClientRect' in page ? page.getBoundingClientRect() : page
  const markup = (typeof svg === 'string' ? svg : new XMLSerializer().serializeToString(svg))
    // characters XML does not allow (modern-screenshot's own clean-up)
    // eslint-disable-next-line no-control-regex -- matching control characters is the point
    .replace(/[\u0000-\u0008\v\f\u000E-\u001F\uD800-\uDFFF￾￿]/gu, '')
  const image = new Image()
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`
  await image.decode()
  // The picture's web fonts load only once it is first drawn, and until then its text
  // lays out in a fallback face (underlines and highlights in the wrong place): draw it
  // small until two drawings agree, then the page once at full size (a full-size probe
  // cost a raster and a 14 MB pixel read per drawing).
  const probe = surface(width, height, Math.min(scale, PROBE_SCALE))
  let previous = fingerprint(probe.draw(image))
  for (const wait of [0, 16, 50, 100, 250, 500]) {
    await new Promise((resolve) => setTimeout(resolve, wait))
    const next = fingerprint(probe.draw(image))
    if (next === previous) break
    previous = next
  }
  const { canvas, paint } = surface(width, height, scale)
  paint(image)
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', 0.92),
  )
  if (!blob) throw new Error('The page picture could not be encoded.')
  return new Uint8Array(await blob.arrayBuffer())
}

/** CSS px to probe pixels: a quarter of the page picture's 192 dpi. */
const PROBE_SCALE = 0.5

/** A canvas `scale` times the CSS size that draws `image` over its whole area on white. */
function surface(width: number, height: number, scale: number) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.ceil(width * scale))
  canvas.height = Math.max(1, Math.ceil(height * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('The page picture could not be drawn.')
  const paint = (image: HTMLImageElement) => {
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
  }
  return {
    canvas,
    paint,
    /** the pixels of a fresh drawing */
    draw(image: HTMLImageElement): Uint8ClampedArray {
      paint(image)
      return context.getImageData(0, 0, canvas.width, canvas.height).data
    },
  }
}

/** A cheap hash of RGBA pixels. */
function fingerprint(pixels: Uint8ClampedArray): number {
  const words = new Uint32Array(pixels.buffer, pixels.byteOffset, pixels.byteLength >> 2)
  let hash = 0
  for (let i = 0; i < words.length; i++) hash = (Math.imul(hash, 31) + words[i]!) | 0
  return hash
}
