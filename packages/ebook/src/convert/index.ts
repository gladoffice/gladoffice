// SPDX-License-Identifier: Apache-2.0
/**
 * Save As for a book (docs/spec/viewers.md, E-book): EPUB, AZW3, PDF and DOCX (a comic
 * has no DOCX). The book is read into the writers' model once, on the first conversion;
 * each writer loads on its own Save As.
 */
import type { Converter } from '@gladoffice/viewer-kit'
import type { Book } from '../book'

export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

export function bookConverters(model: () => Promise<Book>, comic: boolean): Converter[] {
  const all: Converter[] = [
    {
      id: 'epub',
      extensions: ['epub'],
      mimeType: 'application/epub+zip',
      convert: async () => (await import('../epub-write')).writeEpub(await model()),
    },
    {
      id: 'azw3',
      extensions: ['azw3'],
      mimeType: 'application/vnd.amazon.mobi8-ebook',
      convert: async () => (await import('./azw3')).toAzw3(await model()),
    },
    {
      id: 'pdf',
      extensions: ['pdf'],
      mimeType: 'application/pdf',
      convert: async ({ onProgress }) => (await import('./pdf')).toPdf(await model(), onProgress),
    },
    {
      id: 'docx',
      extensions: ['docx'],
      mimeType: DOCX_MIME,
      convert: async () => (await import('./docx')).toDocx(await model()),
    },
  ]
  return comic ? all.filter((c) => c.id !== 'docx') : all
}
