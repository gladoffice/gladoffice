// SPDX-License-Identifier: Apache-2.0
// Books made in code for the tests: nothing downloaded.
import { zipSync } from 'fflate'
import { xhtmlDocument, type Book } from '../src/book'

/** a 1 × 1 red PNG */
export const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
)

/** a 1 × 1 blue PNG */
export const PNG2 = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
)

const enc = new TextEncoder()

/** long enough to span several 4096-byte text records, with multibyte characters */
const filler = (n: number) =>
  Array.from(
    { length: n },
    (_, i) => `<p>Paragraph ${i}: café, naïve, 日本語の文, emoji 📚 and a few more words.</p>`,
  ).join('')

export function sampleBook(): Book {
  return {
    metadata: {
      title: 'A Test Book',
      authors: ['Ada Writer', 'Bo Second'],
      language: 'en',
      identifier: 'urn:uuid:0b6f3c4e-2c1f-4c33-9a59-6a0b9d6c1e01',
      publisher: 'GladOffice Tests',
      description: 'Made in the tests.',
      date: '2026-11-11',
    },
    cover: { href: 'images/cover.png', mediaType: 'image/png', bytes: PNG },
    chapters: [
      {
        href: 'chapter-1.xhtml',
        title: 'Chapter One',
        xhtml: xhtmlDocument(
          'Chapter One',
          `<h1>Chapter One</h1><p>It begins &amp; goes on.</p><img src="images/pic.png" alt="A picture"/>` +
            filler(60) +
            `<h2 id="part-b">Part B</h2><p>See <a href="chapter-2.xhtml#end">the end</a>.</p>`,
          { lang: 'en', stylesheets: ['style.css'] },
        ),
      },
      {
        href: 'chapter-2.xhtml',
        title: 'Chapter Two',
        xhtml: xhtmlDocument(
          'Chapter Two',
          `<h1>Chapter Two</h1>${filler(30)}<p id="end">The end.</p>`,
          { lang: 'en', stylesheets: ['style.css'] },
        ),
      },
    ],
    files: [
      { href: 'images/cover.png', mediaType: 'image/png', bytes: PNG },
      { href: 'images/pic.png', mediaType: 'image/png', bytes: PNG2 },
      { href: 'style.css', mediaType: 'text/css', bytes: enc.encode('p { margin: 0 0 1em; }\n') },
    ],
    toc: [
      {
        label: 'Chapter One',
        href: 'chapter-1.xhtml',
        children: [{ label: 'Part B', href: 'chapter-1.xhtml#part-b' }],
      },
      { label: 'Chapter Two', href: 'chapter-2.xhtml' },
    ],
  }
}

/** a CBZ of two pictures */
export function sampleCbz(): Uint8Array {
  return zipSync({ 'page-01.png': PNG, 'page-02.png': PNG2 })
}

/** a small FB2 book of two sections */
export const FB2 = `<?xml version="1.0" encoding="utf-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0">
<description><title-info><author><first-name>Lev</first-name><last-name>Test</last-name></author>
<book-title>A Short Tale</book-title><lang>en</lang></title-info></description>
<body><section><title><p>First</p></title><p>The fox ran.</p></section>
<section><title><p>Second</p></title><p>The fox &amp; the hound slept.</p></section></body>
</FictionBook>`
