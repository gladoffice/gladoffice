// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Pasted HTML asks no other site for anything (docs/spec/docs-native-clipboard.md,
// Remote pictures and Text fields).
import { describe, expect, it } from 'vitest'

import { linkRemotePictures } from '../src/pasted-html'
import { pastePlainText } from '../src/plain-paste'

const ORIGIN = 'https://gladoffice.example'
const GIF = 'data:image/gif;base64,R0lGODlhAQABAAAAACw='

/** The body of the cleaned HTML, for easy matching. */
function body(html: string): HTMLElement {
  return new DOMParser().parseFromString(html, 'text/html').body
}

describe('linkRemotePictures', () => {
  it('a remote picture becomes a link named by its alternative text', () => {
    const out = linkRemotePictures(
      '<p>Before <img src="https://cdn.example/a/cat.png" alt=" A cat "> after</p>',
      ORIGIN,
    )
    expect(out.linked).toBe(1)
    const link = body(out.html).querySelector('a')!
    expect(link.getAttribute('href')).toBe('https://cdn.example/a/cat.png')
    expect(link.textContent).toBe('A cat')
    expect(body(out.html).querySelector('img')).toBeNull()
    expect(body(out.html).textContent).toBe('Before A cat after')
  })

  it('a remote picture without alternative text is named by its file name and a decorative one goes', () => {
    const out = linkRemotePictures(
      '<img src="//cdn.example/photos/sea%20view.jpg?w=800">' +
        '<img src="http://cdn.example/">' +
        '<img srcset="https://cdn.example/set.png 1x, https://cdn.example/set2.png 2x" alt="set">' +
        '<img src="https://cdn.example/spacer.gif" alt="">',
      ORIGIN,
    )
    const links = [...body(out.html).querySelectorAll('a')].map((a) => [
      a.getAttribute('href'),
      a.textContent,
    ])
    expect(links).toEqual([
      ['https://cdn.example/photos/sea%20view.jpg?w=800', 'sea view.jpg'],
      ['http://cdn.example/', 'cdn.example'],
      ['https://cdn.example/set.png', 'set'],
    ])
    expect(out.linked).toBe(3)
    expect(body(out.html).querySelector('img')).toBeNull()
  })

  it('inline, same-origin and relative pictures stay for the parse rules', () => {
    const html =
      `<p><img src="${GIF}" alt="inline"><img src="blob:${ORIGIN}/1" alt="blob">` +
      `<img src="${ORIGIN}/media/a.png" alt="ours"><img src="pictures/b.png" alt="relative">` +
      `<img src="${GIF}" srcset="https://cdn.example/big.png 2x" alt="inline with set"></p>`
    const out = linkRemotePictures(html, ORIGIN)
    expect(out).toEqual({ html, linked: 0 })
  })

  it('a remote picture inside a link becomes its text', () => {
    const out = linkRemotePictures(
      '<a href="https://site.example/page"><img src="https://cdn.example/logo.png" alt="Logo"></a>',
      ORIGIN,
    )
    const links = body(out.html).querySelectorAll('a')
    expect(links).toHaveLength(1)
    expect(links[0]!.getAttribute('href')).toBe('https://site.example/page')
    expect(links[0]!.textContent).toBe('Logo')
    expect(out.linked).toBe(1)
  })

  it('HTML without remote pictures comes back unchanged', () => {
    const html =
      '<html><head><style>.a{color:red}</style></head><body><p class="a">x</p></body></html>'
    expect(linkRemotePictures(html, ORIGIN)).toEqual({ html, linked: 0 })
  })

  it('style imports are removed', () => {
    const out = linkRemotePictures(
      '<html><head><style>@import url("https://cdn.example/a.css");\n' +
        '@IMPORT "https://cdn.example/b.css" screen;\n' +
        'td { mso-number-format: "0.00"; color: red }</style></head>' +
        '<body><table><tr><td>1</td></tr></table></body></html>',
      ORIGIN,
    )
    const doc = new DOMParser().parseFromString(out.html, 'text/html')
    const css = doc.querySelector('style')!.textContent!
    expect(css).not.toMatch(/import/i)
    // the rest of the sheet stays as written (Excel's number formats live there)
    expect(css).toContain('mso-number-format: "0.00"')
    expect(doc.querySelector('td')!.textContent).toBe('1')
    expect(out.linked).toBe(0)
  })

  it('an at-rule spelled with escapes empties its style', () => {
    const out = linkRemotePictures(
      '<style>@\\69mport url(https://cdn.example/a.css); p { color: red }</style><p>x</p>',
      ORIGIN,
    )
    expect(
      new DOMParser().parseFromString(out.html, 'text/html').querySelector('style')?.textContent ??
        '',
    ).toBe('')
  })
})

describe('pastePlainText', () => {
  function pasteEvent(data: Record<string, string>) {
    const event = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', {
      value: { getData: (type: string) => data[type] ?? '' },
    })
    return event as ClipboardEvent
  }

  it("a text field takes only the clipboard's plain text", () => {
    const field = document.body.appendChild(document.createElement('div'))
    field.contentEditable = 'true'
    field.textContent = 'Cell '
    const range = document.createRange()
    range.selectNodeContents(field)
    range.collapse(false)
    document.getSelection()!.removeAllRanges()
    document.getSelection()!.addRange(range)
    field.addEventListener('paste', pastePlainText)
    const event = pasteEvent({
      'text/html': '<img src="https://cdn.example/a.png">text',
      'text/plain': 'text',
    })
    field.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    expect(field.innerHTML).toBe('Cell text')
    field.remove()
  })
})
