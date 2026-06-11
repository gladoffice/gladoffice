const MAX_DIMENSION = 2048

/**
 * Import an image file as a data URL (documents stay self-contained and
 * portable). Large images are downscaled to keep document size reasonable.
 */
export async function importImageFile(
  file: File | Blob,
): Promise<{ src: string; aspect: number }> {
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
