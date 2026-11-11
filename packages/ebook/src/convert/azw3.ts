// SPDX-License-Identifier: Apache-2.0
/**
 * Save As AZW3 (docs/spec/viewers.md, E-book): pictures a Kindle cannot show (WebP, AVIF)
 * redrawn as PNG first, then our KF8 writer, both loaded only on this Save As.
 */
import type { Book, BookFile } from '../book'

const KINDLE_PICTURES = /^image\/(jpeg|png|gif|svg\+xml)$/

async function asPng(file: BookFile): Promise<BookFile | null> {
  try {
    const bitmap = await createImageBitmap(new Blob([file.bytes.slice()], { type: file.mediaType }))
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
    bitmap.close()
    const blob = await canvas.convertToBlob({ type: 'image/png' })
    return { ...file, mediaType: 'image/png', bytes: new Uint8Array(await blob.arrayBuffer()) }
  } catch {
    return null
  }
}

/** The book as AZW3 bytes. */
export async function toAzw3(book: Book): Promise<Uint8Array> {
  const swap = async (file: BookFile) =>
    file.mediaType.startsWith('image/') && !KINDLE_PICTURES.test(file.mediaType)
      ? await asPng(file)
      : file
  const files = (await Promise.all(book.files.map(swap))).filter((f): f is BookFile => !!f)
  const cover = book.cover ? ((await swap(book.cover)) ?? undefined) : undefined
  const { writeKf8 } = await import('../kf8-write')
  return writeKf8({ ...book, files, ...(cover ? { cover } : { cover: undefined }) })
}
