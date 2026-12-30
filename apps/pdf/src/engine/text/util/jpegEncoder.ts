// SPDX-License-Identifier: Apache-2.0
/** The browser's JPEG encoder, the same on the page and in a worker; null when unavailable. */
export async function encodeJpegInBrowser(
  rgba: Uint8Array,
  width: number,
  height: number,
  quality: number,
): Promise<Uint8Array | null> {
  if (typeof OffscreenCanvas === 'undefined') return null;
  try {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const data = new Uint8ClampedArray(new ArrayBuffer(rgba.length));
    data.set(rgba);
    ctx.putImageData(new ImageData(data, width, height), 0, 0);
    const blob = await canvas.convertToBlob({
      type: 'image/jpeg',
      quality: Math.max(0.05, Math.min(1, quality / 100)),
    });
    return new Uint8Array(await blob.arrayBuffer());
  } catch {
    return null;
  }
}
