// SPDX-License-Identifier: Apache-2.0
// The first page's title, which a still-untitled document's first save suggests as its
// file name, and the name every export takes (docs/spec/shell.md, First save suggests the first
// page's title; Exports are named as Save As names the document).
import { firstSaveStem } from '@gladoffice/platform/file-stem'
import { safeFileName } from '../export/gladoffice-file'
import { paragraphsText, textParagraphs } from '../text/runs'
import type { ArtboardDocument, CanvasElement, TextElement } from '../types'

/**
 * The text of page 1's title: the text whose role or placeholder is `title`, else the
 * largest text, the top-most of equals. '' when the page has no text. A video's first
 * scene is its first page.
 */
export function firstPageTitle(doc: ArtboardDocument): string {
  const texts: { el: TextElement; text: string }[] = []
  const visit = (els: CanvasElement[]) => {
    for (const el of els) {
      if (el.hidden) continue
      if (el.type === 'group') visit(el.children)
      else if (el.type === 'text') {
        const text = paragraphsText(textParagraphs(el)).trim()
        if (text) texts.push({ el, text })
      }
    }
  }
  visit(doc.pages[0]?.elements ?? [])
  const titled = texts.find(({ el }) => el.role === 'title' || el.placeholder === 'title')
  if (titled) return titled.text
  texts.sort((a, b) => b.el.fontSize - a.el.fontSize || a.el.y - b.el.y)
  return texts[0]?.text ?? ''
}

/**
 * The name an export of the document takes, without its extension: the one Save As would
 * suggest. `fileStem` is the latest of the file it was opened or saved as and the name the
 * user gave it; a document still on its untitled name takes its first page's title.
 */
export function exportStem(
  doc: ArtboardDocument,
  names: { untitledName: string; fileStem?: string | undefined },
): string {
  if (names.fileStem !== undefined) return safeFileName(names.fileStem)
  if (doc.name !== names.untitledName) return safeFileName(doc.name)
  return firstSaveStem(firstPageTitle(doc)) || safeFileName(doc.name)
}
