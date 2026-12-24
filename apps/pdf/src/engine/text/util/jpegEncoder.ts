// SPDX-License-Identifier: Apache-2.0
/** Browser JPEG encoder for the compressor (canvas.toBlob); null when unavailable. */
export async function encodeJpegInBrowser(
  rgba: Uint8Array,
  width: number,
  height: number,
  quality: number,
): Promise<Uint8Array | null> {
  if (typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const data = new Uint8ClampedArray(new ArrayBuffer(rgba.length));
    data.set(rgba);
    ctx.putImageData(new ImageData(data, width, height), 0, 0);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', Math.max(0.05, Math.min(1, quality / 100))),
    );
    if (!blob) return null;
    return new Uint8Array(await blob.arrayBuffer());
  } catch {
    return null;
  }
}
