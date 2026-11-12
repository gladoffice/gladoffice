// SPDX-License-Identifier: Apache-2.0
import { trustedHtml } from '@gladoffice/platform/trusted-types'
/**
 * Save As DOCX and Edit as a document (docs/spec/viewers.md, E-book): each chapter as a
 * Heading 1 with its headings, paragraphs, lists, tables and pictures, through the
 * repository's Word writer (`@gladoffice/markdown-docx`), loaded on use.
 */
import type { Book } from '../book'

function base64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

/** one HTML body: every chapter under its title, pictures inline as data URLs */
function bookHtml(book: Book, pictures = true): string {
  const files = new Map(book.files.map((f) => [f.href, f]))
  const parts: string[] = []
  for (const chapter of book.chapters) {
    const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(chapter.xhtml)?.[1] ?? ''
    const doc = new DOMParser().parseFromString(trustedHtml(`<body>${body}</body>`), 'text/html')
    for (const img of doc.querySelectorAll('img')) {
      const file = files.get(img.getAttribute('src') ?? '')
      if (pictures && file && /^image\/(png|jpeg|gif|webp|avif)$/.test(file.mediaType))
        img.setAttribute('src', `data:${file.mediaType};base64,${base64(file.bytes)}`)
      else img.replaceWith(doc.createTextNode(img.getAttribute('alt') ?? ''))
    }
    for (const svg of doc.querySelectorAll('svg')) svg.remove()
    // the chapter's own first heading is its title; otherwise one is added
    const first = doc.body.querySelector('h1,h2,h3,h4,h5,h6,p')
    if (first && /^H[1-6]$/.test(first.tagName) && first.textContent?.trim() === chapter.title) {
      const h1 = doc.createElement('h1')
      h1.replaceChildren(...first.childNodes)
      first.replaceWith(h1)
    } else {
      const h1 = doc.createElement('h1')
      h1.textContent = chapter.title
      doc.body.prepend(h1)
    }
    // later H1s step down a level so each chapter is one Heading 1
    for (const h of doc.body.querySelectorAll('h1')) {
      if (h === doc.body.firstElementChild) continue
      const h2 = doc.createElement('h2')
      h2.replaceChildren(...h.childNodes)
      h.replaceWith(h2)
    }
    parts.push(doc.body.innerHTML)
  }
  return parts.join('\n')
}

/** a data-URL picture the Word writer can embed */
async function inlineImage(src: string) {
  const match = /^data:(image\/(?:png|jpeg|gif|webp|avif));base64,([A-Za-z0-9+/=]+)$/.exec(src)
  if (!match) return null
  try {
    let mime = match[1]!
    let bytes = Uint8Array.from(atob(match[2]!), (c) => c.charCodeAt(0))
    const bitmap = await createImageBitmap(new Blob([bytes], { type: mime }))
    const size = { widthPx: bitmap.width, heightPx: bitmap.height }
    if (mime === 'image/webp' || mime === 'image/avif') {
      // Word reads PNG, JPEG and GIF
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
      bytes = new Uint8Array(
        await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer(),
      )
      mime = 'image/png'
    }
    bitmap.close()
    return {
      base64: base64(bytes),
      mime: mime as 'image/png' | 'image/jpeg' | 'image/gif',
      ...size,
    }
  } catch {
    return null
  }
}

/** The book as a Word document. */
export async function toDocx(book: Book): Promise<Uint8Array> {
  const { htmlToMarkdown, markdownToDocx } = await import('@gladoffice/markdown-docx')
  const markdown = await htmlToMarkdown(bookHtml(book))
  return markdownToDocx(markdown, inlineImage)
}
