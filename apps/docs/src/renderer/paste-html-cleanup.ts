// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { linkRemotePictures, type PastedHtml } from '@gladoffice/ui/pasted-html'
import { numberListItems } from '@gladoffice/docs-core/editor/list-starts'
import { withWordLists } from '@gladoffice/docs-core/editor/paste-word'
import {
  isForeignPasteHtml,
  pushDownWebInlineStyles,
} from '@gladoffice/docs-core/editor/paste-web-html'

// Pictures from other sites become links first: never fetched, whatever CSP the host
// serves (docs-native-clipboard.md, Remote pictures)
export function cleanPastedHtml(
  html: string,
  pictures: PastedHtml = linkRemotePictures(html),
): string {
  const cleaned = unwrapSingleCellTable(
    withWordLists(pictures.html)
      // within one comment: Word's `<![if !vml]>` before a shown picture is a whole comment
      // of its own once a parser has written the HTML again
      .replace(/<!--\[if(?:(?!-->)[\s\S])*?<!\[endif\]-->/g, '')
      .replace(/<o:p>[\s\S]*?<\/o:p>/g, '')
      .replace(/<li([^>]*)>\s*<p[^>]*>([\s\S]*?)<\/p>\s*<\/li>/g, '<li$1>$2</li>'),
  )
  const numbered = /<ol[^>]*\sstart|<li[^>]*\svalue/i.test(cleaned) ? numberLists(cleaned) : cleaned
  return isForeignPasteHtml(html) ? pushDownWebInlineStyles(numbered) : numbered
}
function numberLists(html: string): string {
  const { documentElement: page, body } = new window.DOMParser().parseFromString(
    trustedHtml(html),
    'text/html',
  )
  numberListItems(body)
  return page.outerHTML
}
export function htmlFallbackText(html: string): string {
  if (!html) return ''
  try {
    const body = new window.DOMParser().parseFromString(trustedHtml(html), 'text/html').body
    for (const block of body.querySelectorAll('p,div,li,tr,h1,h2,h3,h4,h5,h6,br')) {
      block.after(body.ownerDocument.createTextNode('\n'))
    }
    return (body.textContent ?? '').replace(/\n{2,}/g, '\n').trim()
  } catch {
    return ''
  }
}
function unwrapSingleCellTable(html: string): string {
  if (!/<table/i.test(html)) return html
  try {
    const doc = new window.DOMParser().parseFromString(trustedHtml(html), 'text/html')
    const body = doc.body
    const tables = body.querySelectorAll('table')
    if (tables.length !== 1) return html
    const table = tables[0]!
    // The table must be the only real content of the paste. Text equality
    // covers prose ANYWHERE outside the table — including inside wrappers
    // that also contain it — and Element.textContent excludes HTML comments,
    // so Excel's StartFragment markers don't block the unwrap.
    if ((body.textContent ?? '').trim() !== (table.textContent ?? '').trim()) return html
    // text-less content outside the table (images, separators) also keeps it
    if (
      [...body.querySelectorAll('img,svg,video,hr')].some((element) => !table.contains(element))
    ) {
      return html
    }
    const cells = table.querySelectorAll('td,th')
    if (cells.length !== 1) return html
    if (cells[0]!.querySelector('table')) return html
    return cells[0]!.innerHTML
  } catch {
    return html
  }
}
