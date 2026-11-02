// SPDX-License-Identifier: Apache-2.0
import { MessageChannel } from 'node:worker_threads'
import { afterEach, expect, it, vi } from 'vitest'
import type { OfficeFile } from '@gladoffice/platform'
import { convertOfficeToPdf } from '../../src/office-pdf'
import { setLanguage } from '../../src/i18n/runtime.svelte'

// the runtime's channel is the platform's; node's ports behave like the browser's here
vi.stubGlobal('MessageChannel', MessageChannel)

const docx: OfficeFile = {
  id: 'source',
  name: 'Report.docx',
  bytes: new Uint8Array([80, 75, 3, 4]),
  mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  lastModified: 1,
}
const pdfBytes = new TextEncoder().encode('%PDF-1.7\n%%EOF')

interface Nested {
  frame: HTMLIFrameElement
  initialize: Record<string, unknown>
  port: MessagePort
  received: Array<Record<string, unknown>>
}

/** The nested editor frame: says ready, and hands back what the module initialized it with. */
async function nestedEditor(): Promise<Nested> {
  const frame = await vi.waitFor(() => {
    const found = document.querySelector('iframe')
    if (!found) throw new Error('no frame yet')
    return found
  })
  const post = vi.fn()
  Object.defineProperty(frame.contentWindow!, 'postMessage', { value: post, configurable: true })
  window.dispatchEvent(
    new MessageEvent('message', {
      origin: location.origin,
      source: frame.contentWindow,
      data: { type: 'ready' },
    }),
  )
  await vi.waitFor(() => expect(post).toHaveBeenCalled())
  const [initialize, origin, transfer] = post.mock.calls[0]!
  expect(origin).toBe(location.origin)
  const port = (transfer as MessagePort[])[0]!
  const received: Array<Record<string, unknown>> = []
  ;(port as unknown as MessageChannel['port1']).on('message', (data: Record<string, unknown>) =>
    received.push(data),
  )
  return { frame, initialize, port, received }
}

afterEach(async () => {
  document.body.replaceChildren()
  await setLanguage('en')
})

it('shell converts an Office file to PDF in a hidden editor', async () => {
  const progress = vi.fn()
  const result = convertOfficeToPdf(docx, { onProgress: progress }, { lang: 'en', retryMs: 10 })
  const nested = await nestedEditor()
  const { frame, initialize, port, received } = nested

  // out of sight, but laid out at a real size, and never focusable
  expect(frame.style.opacity).toBe('0')
  expect(frame.style.pointerEvents).toBe('none')
  expect(parseInt(frame.style.width)).toBeGreaterThan(600)
  expect(frame.hasAttribute('inert')).toBe(true)
  expect(frame.getAttribute('aria-hidden')).toBe('true')
  expect(frame.src).toMatch(/editor\.html$/)
  expect(initialize).toMatchObject({
    type: 'initialize',
    kind: 'docs',
    theme: 'light',
    lang: 'en',
    ai: false,
    file: { name: 'Report.docx' },
  })
  const sessionId = initialize.agentSessionId as string
  expect(sessionId).toMatch(/.{8,}/)

  // messages a tab would act on are ignored: no tab, no recent file, no recovery copy
  port.postMessage({ type: 'title', title: 'Report' })
  port.postMessage({ type: 'dirty', dirty: true })
  port.postMessage({ type: 'mounted' })
  const request = async (count: number) => {
    await vi.waitFor(() =>
      expect(received.filter((message) => message.type === 'agent-request')).toHaveLength(count),
    )
    return received.filter((message) => message.type === 'agent-request')[count - 1]!
  }
  const first = await request(1)
  expect(first).toMatchObject({ sessionId, method: 'exportAs', args: { format: 'pdf' } })
  // still opening: asked again
  port.postMessage({
    type: 'agent-response',
    sessionId,
    requestId: first.requestId,
    reply: { ok: false, code: 'stale', message: 'The document is still opening.' },
  })
  const second = await request(2)
  port.postMessage({
    type: 'agent-progress',
    sessionId,
    requestId: second.requestId,
    progress: { done: 1, total: 2 },
  })
  port.postMessage({
    type: 'agent-response',
    sessionId,
    requestId: second.requestId,
    reply: {
      ok: true,
      value: {
        id: 'x',
        name: 'Report.pdf',
        bytes: pdfBytes,
        mimeType: 'application/pdf',
        lastModified: 2,
      },
    },
  })
  const pdf = await result
  expect(pdf.name).toBe('Report.pdf')
  expect(pdf.mimeType).toBe('application/pdf')
  expect(new TextDecoder().decode(pdf.bytes.slice(0, 5))).toBe('%PDF-')
  expect(pdf.id).not.toBe(docx.id)
  expect(progress).toHaveBeenCalledWith(1, 2)
  await vi.waitFor(() => expect(received.some((message) => message.type === 'dispose')).toBe(true))
  await vi.waitFor(() => expect(document.querySelector('iframe')).toBeNull())
})

it('an Office conversion that fails says why in the user language and removes its frame', async () => {
  await setLanguage('de')
  const result = convertOfficeToPdf(docx, {}, { lang: 'de', retryMs: 10 })
  const { port, received } = await nestedEditor()
  port.postMessage({ type: 'failed', message: 'Kaputt.' })
  const error = await result.catch((caught: unknown) => caught)
  expect(error).toBeInstanceOf(Error)
  expect((error as Error).message).toContain('Report.docx')
  expect((error as Error).message).toContain('Kaputt.')
  await vi.waitFor(() => expect(received.some((message) => message.type === 'dispose')).toBe(true))
  await vi.waitFor(() => expect(document.querySelector('iframe')).toBeNull())
})

it('an Office conversion rejects files no Office editor opens without making a frame', async () => {
  const error = await convertOfficeToPdf(
    { ...docx, name: 'notes.pdf', mimeType: 'application/pdf' },
    {},
    { lang: 'en' },
  ).catch((caught: unknown) => caught)
  expect((error as Error).message).toContain('notes.pdf')
  expect(document.querySelector('iframe')).toBeNull()
})

it('an aborted Office conversion rejects with AbortError and disposes the editor', async () => {
  const abort = new AbortController()
  const result = convertOfficeToPdf(docx, { signal: abort.signal }, { lang: 'en' })
  const { port, received } = await nestedEditor()
  port.postMessage({ type: 'mounted' })
  await vi.waitFor(() =>
    expect(received.some((message) => message.type === 'agent-request')).toBe(true),
  )
  abort.abort()
  const error = await result.catch((caught: unknown) => caught)
  expect((error as DOMException).name).toBe('AbortError')
  await vi.waitFor(() => expect(received.some((message) => message.type === 'dispose')).toBe(true))
  await vi.waitFor(() => expect(document.querySelector('iframe')).toBeNull())
})

it('an Office conversion that never mounts times out in the user language', async () => {
  const result = convertOfficeToPdf(docx, {}, { lang: 'en', mountTimeoutMs: 50 })
  await nestedEditor()
  const error = await result.catch((caught: unknown) => caught)
  expect((error as Error).message).toContain('Report.docx')
  await vi.waitFor(() => expect(document.querySelector('iframe')).toBeNull())
})
