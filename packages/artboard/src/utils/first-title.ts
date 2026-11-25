// SPDX-License-Identifier: Apache-2.0
// The first page's title, which a still-untitled document's first save suggests as its
// file name (docs/spec/shell.md, First save suggests the first page's title).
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
