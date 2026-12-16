// SPDX-License-Identifier: Apache-2.0
// Export as Word of an .html file runs html2docx on the content origin (docs/spec/editors/
// code-text.md, HTML to Word; docs/spec/architecture.md, Outside content): the app frames the
// page sandboxed, and takes its answer and its resize requests only from that frame, at the
// content origin (the page's named exception keeps its origin for html2canvas).
import { afterEach, expect, it, vi } from 'vitest'
import { contentOrigin } from '@gladoffice/ui/content-frame'
import { htmlToDocx } from '../src/html-word'

afterEach(() => document.body.replaceChildren())

const say = (source: MessageEventSource | null, origin: string, data: unknown) =>
  dispatchEvent(new MessageEvent('message', { source, origin, data }))

it('Export as Word takes the document only from its own content frame and sizes it within bounds', async () => {
  const content = contentOrigin()
  const other = document.body.appendChild(document.createElement('iframe'))
  const result = htmlToDocx('<p>Hello</p>')
  const frame = document.querySelector<HTMLIFrameElement>('iframe:not(:first-child)')!
  expect(frame).not.toBe(other)
  // the content origin's page: scripts, and its own origin, never the app's
  expect(frame.getAttribute('sandbox')).toBe('allow-scripts allow-same-origin')
  expect(new URL(frame.src).origin).toBe(content)
  expect(content).not.toBe(location.origin)
  expect(new URL(frame.src).pathname).toMatch(/^\/html2docx(\.[a-z0-9]+)?\.html$/i)
  // the page gets the HTML once it says it is ready, and only it
  const posted = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {})
  say(frame.contentWindow, 'null', { type: 'gladoffice-content-ready' })
  expect(posted).not.toHaveBeenCalled()
  say(frame.contentWindow, content, { type: 'gladoffice-content-ready' })
  expect(posted).toHaveBeenCalledWith({ html: '<p>Hello</p>', type: 'gladoffice-content' }, content)

  // a resize from its own frame at the content origin only, within bounds
  const viewport = { type: 'gladoffice-html2docx-viewport', width: 5, height: 5 }
  say(other.contentWindow, content, viewport)
  say(frame.contentWindow, location.origin, viewport)
  say(frame.contentWindow, 'null', viewport)
  expect(frame.style.width).toBe('794px')
  say(frame.contentWindow, content, { ...viewport, width: 1e9, height: 0 })
  expect([frame.style.width, frame.style.height]).toEqual(['8192px', '1px'])
  say(frame.contentWindow, content, { type: 'gladoffice-html2docx-viewport', width: 'x' })
  expect(frame.style.width).toBe('8192px')

  // the answer from another frame or another origin is not taken
  const forged = { type: 'gladoffice-html2docx', ok: true, docx: new Uint8Array([9]) }
  say(other.contentWindow, content, forged)
  say(frame.contentWindow, location.origin, forged)
  say(frame.contentWindow, 'null', forged)
  const docx = new Uint8Array([0x50, 0x4b, 3, 4])
  say(frame.contentWindow, content, { type: 'gladoffice-html2docx', ok: true, docx })
  await expect(result).resolves.toBe(docx)
  // the frame is gone with the answer
  expect(frame.isConnected).toBe(false)
})

it('Export as Word reports what the content page could not convert', async () => {
  const content = contentOrigin()
  const failed = htmlToDocx('<p>x</p>')
  const frame = document.querySelector('iframe')!
  say(frame.contentWindow, content, { type: 'gladoffice-html2docx', ok: false, error: 'Broken' })
  await expect(failed).rejects.toThrow('Broken')
  expect(document.querySelector('iframe')).toBeNull()
  // an answer that is not a document is a failure, never bytes
  const odd = htmlToDocx('<p>x</p>')
  const second = document.querySelector('iframe')!
  say(second.contentWindow, content, { type: 'gladoffice-html2docx', ok: true, docx: 'PK' })
  await expect(odd).rejects.toThrow('The conversion failed')
})
