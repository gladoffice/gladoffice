// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The app answers a content page's ready only from that frame, at the opaque origin a
// sandboxed page has, or for the one named exception at the content origin
// (docs/spec/architecture.md, Outside content, Messages, checked both ways).
import { afterEach, expect, it, vi } from 'vitest'
import { CONTENT_SANDBOX, contentOrigin, sendWhenReady } from '../src/content-frame'

afterEach(() => document.body.replaceChildren())

function framed() {
  const frame = document.body.appendChild(document.createElement('iframe'))
  const posted = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {})
  return { frame, posted }
}
const ready = (
  source: MessageEventSource | null,
  origin: string,
  type = 'gladoffice-content-ready',
) => dispatchEvent(new MessageEvent('message', { source, origin, data: { type } }))

it('the app answers only its own frame’s ready, from the opaque origin, with the content', () => {
  const { frame, posted } = framed()
  const other = framed()
  const stop = sendWhenReady(frame, { html: '<p>secret</p>' })
  // another frame, the app's own window, or this frame at a real origin (navigated away from
  // the sandboxed page) gets nothing
  ready(other.frame.contentWindow, 'null')
  ready(window, 'null')
  ready(frame.contentWindow, 'https://attacker.example')
  ready(frame.contentWindow, location.origin)
  ready(frame.contentWindow, 'null', 'something-else')
  expect(posted).not.toHaveBeenCalled()
  expect(other.posted).not.toHaveBeenCalled()
  ready(frame.contentWindow, 'null')
  expect(posted).toHaveBeenCalledOnce()
  expect(posted).toHaveBeenCalledWith({ html: '<p>secret</p>', type: 'gladoffice-content' }, '*')
  stop()
  // once it stops listening, a reload's ready is not answered
  ready(frame.contentWindow, 'null')
  expect(posted).toHaveBeenCalledOnce()
})

it('a same-origin content page is answered only from the content origin', () => {
  // the one named exception (architecture.md, Outside content): html2docx keeps its origin
  const { frame, posted } = framed()
  frame.setAttribute('sandbox', CONTENT_SANDBOX.html2docx)
  expect(frame.getAttribute('sandbox')).toContain('allow-same-origin')
  const stop = sendWhenReady(frame, { html: '<p>x</p>' })
  ready(frame.contentWindow, 'null')
  ready(frame.contentWindow, location.origin)
  ready(frame.contentWindow, 'https://attacker.example')
  expect(posted).not.toHaveBeenCalled()
  ready(frame.contentWindow, contentOrigin())
  expect(posted).toHaveBeenCalledOnce()
  expect(posted).toHaveBeenCalledWith(
    { html: '<p>x</p>', type: 'gladoffice-content' },
    contentOrigin(),
  )
  stop()
})
