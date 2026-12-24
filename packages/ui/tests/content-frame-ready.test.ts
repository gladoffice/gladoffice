// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The app answers a content page's ready only from that frame, at the opaque origin a
// sandboxed page has, or for the one named exception at the content origin
// (docs/spec/architecture.md, Outside content, Messages, checked both ways).
import { afterEach, expect, it, vi } from 'vitest'
import {
  CONTENT_SANDBOX,
  contentFrame,
  contentOrigin,
  contentUrl,
  sendWhenReady,
} from '../src/content-frame'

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

function watchedPage() {
  // the frame's window as a stand-in: jsdom's own Location cannot be watched
  const page = { postMessage: vi.fn(), location: { replace: vi.fn() } }
  const frame = document.body.appendChild(document.createElement('iframe'))
  vi.spyOn(frame, 'contentWindow', 'get').mockReturnValue(page as unknown as Window)
  const say = (type: string) => {
    const event = new Event('message')
    Object.defineProperties(event, {
      source: { value: page },
      origin: { value: 'null' },
      data: { value: { type } },
    })
    dispatchEvent(event)
  }
  const sent = (html: string) =>
    expect(page.postMessage).toHaveBeenLastCalledWith({ html, type: 'gladoffice-content' }, '*')
  return { page, frame, say, sent }
}

it('new content waits until the page took the last, then loads the page again', () => {
  const { page, frame, say, sent } = watchedPage()
  const stopFirst = contentFrame('show', { html: 'first' })(frame)
  expect(frame.src).toBe(contentUrl('show'))
  say('gladoffice-content-ready')
  sent('first')
  // the page has the first content on its way and has not shown it: loading it again now
  // would be stopped when it does (document.open), so the load waits for its word
  stopFirst()
  const stopSecond = contentFrame('show', { html: 'second' })(frame)
  expect(page.location.replace).not.toHaveBeenCalled()
  say('gladoffice-content-shown')
  expect(page.location.replace).toHaveBeenCalledOnce()
  say('gladoffice-content-ready')
  sent('second')
  say('gladoffice-content-shown')
  stopSecond()
  // content for a page that shows the last loads it again at once
  const stopThird = contentFrame('show', { html: 'third' })(frame)
  expect(page.location.replace).toHaveBeenCalledTimes(2)
  // and content for a page still loading goes to it when it is ready, with no other load
  stopThird()
  const stopFourth = contentFrame('show', { html: 'fourth' })(frame)
  say('gladoffice-content-ready')
  sent('fourth')
  expect(page.location.replace).toHaveBeenCalledTimes(2)
  stopFourth()
})

it('a ready from what the page shows does not hold back new content', () => {
  const { page, frame, say, sent } = watchedPage()
  const stopFirst = contentFrame('embed', { html: 'first' })(frame)
  say('gladoffice-content-ready')
  say('gladoffice-content-shown')
  // the shown snippet posts a ready of its own and never says shown
  say('gladoffice-content-ready')
  sent('first')
  stopFirst()
  const stopSecond = contentFrame('embed', { html: 'second' })(frame)
  expect(page.location.replace).toHaveBeenCalledOnce()
  stopSecond()
})

it('a frame whose page never said ready is loaded again on new content', () => {
  const { page, frame, say, sent } = watchedPage()
  const stopFirst = contentFrame('show', { html: 'first' })(frame)
  // the content origin is unreachable: the frame finishes loading an error page
  frame.dispatchEvent(new Event('load'))
  stopFirst()
  const stopSecond = contentFrame('show', { html: 'second' })(frame)
  expect(page.location.replace).toHaveBeenCalledOnce()
  say('gladoffice-content-ready')
  sent('second')
  stopSecond()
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

it('F6 told by a page that runs no script of its content is pressed on its frame', () => {
  const { frame, say } = watchedPage()
  const pressed = vi.fn()
  const listen = (event: KeyboardEvent) => pressed(event.key, event.target)
  addEventListener('keydown', listen)
  const stopShow = contentFrame('show', { html: 'x' })(frame)
  say('gladoffice-content-leave')
  expect(pressed).toHaveBeenCalledExactlyOnceWith('F6', frame)
  stopShow()
  // an embed's own scripts could say it too: they never move the app's focus
  const stopEmbed = contentFrame('embed', { html: 'x' })(frame)
  say('gladoffice-content-leave')
  expect(pressed).toHaveBeenCalledOnce()
  stopEmbed()
  removeEventListener('keydown', listen)
})
