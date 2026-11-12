// SPDX-License-Identifier: Apache-2.0
// From the design editor (same author as GladOffice); see NOTICE.
// Modified by GladOffice.
const MAX_DIMENSION = 2048

/**
 * Import an image file as a data URL (documents stay self-contained and
 * portable). Large images are downscaled to keep document size reasonable.
 */
export async function importImageFile(file: File | Blob): Promise<{ src: string; aspect: number }> {
  const bitmap = await createImageBitmap(file)
  const { width, height } = bitmap
  const aspect = width / height || 1

  const scale = Math.min(1, MAX_DIMENSION / Math.max(width, height))
  if (scale === 1 && file.type !== 'image/heic') {
    bitmap.close()
    const src = await blobToDataUrl(file)
    return { src, aspect }
  }

  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const isPhoto = file.type === 'image/jpeg' || file.type === 'image/webp'
  const src = canvas.toDataURL(isPhoto ? 'image/jpeg' : 'image/png', 0.9)
  return { src, aspect }
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}

/**
 * Open the system file chooser for a single image. Resolves null when the user
 * cancels. Must be called from a user gesture (click, double-click).
 */
export function pickImageFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null), { once: true })
    input.addEventListener('cancel', () => resolve(null), { once: true })
    input.click()
  })
}

/** `<name>-01.png`: the page's number, padded so the files sort in page order */
export function pictureName(name: string, ext: string, index: number, count: number): string {
  return `${name}-${String(index + 1).padStart(Math.max(2, String(count).length), '0')}.${ext}`
}

/**
 * Several pages' pictures as one ZIP (docs/spec/conversions.md, All pages as one ZIP).
 * Stored, not deflated: PNG and JPG are compressed already. fflate loads on the export.
 */
export async function zipPictures(
  name: string,
  ext: 'png' | 'jpg',
  pictures: Blob[],
): Promise<Blob> {
  const { zipSync } = await import('fflate')
  const files: Record<string, Uint8Array> = {}
  for (const [i, picture] of pictures.entries())
    files[pictureName(name, ext, i, pictures.length)] = new Uint8Array(await picture.arrayBuffer())
  return new Blob([zipSync(files, { level: 0 }) as BlobPart], { type: 'application/zip' })
}
