// SPDX-License-Identifier: Apache-2.0
// In-book links in a page where no listener runs (WebKit, a frame sandboxed without
// scripts): docs/spec/viewers.md, E-book.
import { expect, test } from 'vitest'
import { listenersRun, relayLinks } from '../src/frame-relay'

function page(body: string): { frame: HTMLIFrameElement; doc: Document } {
  const frame = document.createElement('iframe')
  document.body.append(frame)
  const doc = frame.contentDocument!
  doc.body.innerHTML = body
  return { frame, doc }
}

test('listeners run in an ordinary page', () => {
  const { doc } = page('<p>x</p>')
  expect(listenersRun(doc)).toBe(true)
})

test('a page where no listener runs gets its links relayed from outside', () => {
  const { doc } = page(
    '<p><a href="chapter-2.xhtml#end">in</a> <a href="https://example.com/">out</a> <a>none</a></p>' +
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">' +
      '<a xlink:href="https://example.org/"><text>svg</text></a></svg>',
  )
  relayLinks(doc)
  const hrefs = [...doc.querySelectorAll('a')].map(
    (a) => a.getAttribute('href') ?? a.getAttributeNS('http://www.w3.org/1999/xlink', 'href'),
  )
  expect(hrefs).toEqual(['#gladoffice-link-0', '#gladoffice-link-1', null, '#gladoffice-link-2'])
  // the old SVG link attribute is gone, so nothing can navigate the page away
  expect(doc.querySelector('svg a')!.hasAttributeNS('http://www.w3.org/1999/xlink', 'href')).toBe(
    false,
  )
})

test('the relay hands back the clicked link once', () => {
  // the test's own window: jsdom cannot rewrite an about:blank frame's address
  document.body.innerHTML = '<a href="chapter-2.xhtml#end">in</a> <a href="mailto:a@b.c">m</a>'
  const relay = relayLinks(document)
  expect(relay.clicked()).toBeNull()
  location.hash = '#gladoffice-link-1'
  expect(relay.clicked()).toEqual({ a: document.querySelectorAll('a')[1], href: 'mailto:a@b.c' })
  // the fragment is cleared, so the same link can be followed again
  expect(location.hash).toBe('')
  expect(relay.clicked()).toBeNull()
  // a fragment of the book's own is not a relayed link
  location.hash = '#gladoffice-link-9'
  expect(relay.clicked()).toBeNull()
})
