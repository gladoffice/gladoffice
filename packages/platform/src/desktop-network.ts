// SPDX-License-Identifier: Apache-2.0
// What the desktop app sends and hears for the page over the network: its `fetch` (the mobile
// app's too) and the bridge's channel. Loaded with the first request or by the app's shell, so
// no browser's first load carries it; an app has the file on disk.
import { invoke, listen } from './desktop'

const aborted = () => new DOMException('The request was aborted.', 'AbortError')
const unreachable = () => new TypeError('Failed to fetch')
/** Statuses whose response has no body (the Response constructor refuses one). */
const NULL_BODY = new Set([101, 103, 204, 205, 304])

interface FetchHead {
  status: number
  statusText: string
  headers: [string, string][]
}

/** A request body the app can send: text or bytes. */
async function bodyBytes(body: BodyInit | null | undefined): Promise<Uint8Array | undefined> {
  if (typeof body === 'string') return new TextEncoder().encode(body)
  if (body instanceof Blob) return new Uint8Array(await body.arrayBuffer())
  if (body instanceof ArrayBuffer) return new Uint8Array(body)
  if (ArrayBuffer.isView(body)) {
    const bytes = new Uint8Array(body.buffer, body.byteOffset, body.byteLength)
    // the IPC copies a view's whole buffer: a piece of a large file goes alone
    return bytes.byteLength < bytes.buffer.byteLength ? bytes.slice() : bytes
  }
  return undefined
}

/**
 * `fetch` sent by the desktop app (docs/spec/desktop-network.md): `fetch_send` sends the
 * request (the body raw, the rest in a header), `fetch_read` hands the response body over
 * piece by piece, `fetch_cancel` aborts it. Only POST, PUT and PATCH with a text or byte body,
 * and GET without one (Test connection's model list); a PUT may be empty, which asks how far an
 * upload to Google Drive came. The app never follows a redirect, so
 * `redirect: 'error'` fails on one like a browser does.
 */
export const desktopFetch: typeof fetch = async (input, init: RequestInit = {}) => {
  // a Request carries its own method, headers, body and signal, which only `init` gives here
  if (typeof Request !== 'undefined' && input instanceof Request)
    throw new TypeError('The desktop app sends a URL with its options, not a Request.')
  const url = String(input)
  const method = (init.method ?? 'GET').toUpperCase()
  const bytes =
    init.body == null && (method === 'GET' || method === 'PUT')
      ? new Uint8Array(0)
      : ['POST', 'PUT', 'PATCH'].includes(method)
        ? await bodyBytes(init.body)
        : undefined
  if (!bytes)
    throw new TypeError(
      'The desktop app sends only GET requests, and POST, PUT and PATCH requests with a text or byte body.',
    )
  const signal = init.signal ?? undefined
  if (signal?.aborted) throw aborted()
  const id = crypto.randomUUID()
  const cancel = () => void invoke<void>('fetch_cancel', { id }).catch(() => undefined)
  signal?.addEventListener('abort', cancel, { once: true })
  const finish = () => signal?.removeEventListener('abort', cancel)
  let head: FetchHead
  try {
    const request = { id, url, method, headers: [...new Headers(init.headers).entries()] }
    head = await invoke<FetchHead>('fetch_send', { request }, bytes)
  } catch (error) {
    finish()
    if (signal?.aborted) throw aborted()
    // Work fully offline refused it (docs/spec/desktop.md, Offline mode): the AI panel says so
    throw error === 'offline' ? new TypeError('offline') : unreachable()
  }
  const redirected = head.status >= 300 && head.status < 400
  if (head.status < 200 || (redirected && init.redirect === 'error')) {
    finish()
    cancel()
    throw unreachable()
  }
  const options = { status: head.status, statusText: head.statusText, headers: head.headers }
  if (NULL_BODY.has(head.status)) {
    finish()
    cancel()
    return new Response(null, options)
  }
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const piece = new Uint8Array(await invoke<ArrayBuffer>('fetch_read', { id }))
        if (piece.byteLength) return controller.enqueue(piece)
        finish()
        controller.close()
      } catch {
        finish()
        controller.error(signal?.aborted ? aborted() : unreachable())
      }
    },
    cancel() {
      finish()
      cancel()
    },
  })
  return new Response(body, options)
}

/**
 * The desktop app's bridge endpoint as the page sees it (docs/spec/browser-bridge.md,
 * Desktop endpoint): NDJSON both ways. The app announces mail with a `bridge-mail` event
 * and the page takes it with `bridge_receive`; the first take tells the app the page
 * listens.
 */
export interface DesktopBridgeChannel {
  /** Hand the page's mail (bytes of NDJSON lines) to `receive` from now on, starting with any that waited. */
  listen(receive: (bytes: Uint8Array) => void): Promise<void>
  /** Send NDJSON lines to the clients. */
  send(lines: string): Promise<void>
}

export function desktopBridgeChannel(): DesktopBridgeChannel {
  const encoder = new TextEncoder()
  return {
    async listen(receive) {
      let taking = false
      let again = false
      // one take at a time, so mail is handed over in order
      const take = async () => {
        if (taking) return void (again = true)
        taking = true
        try {
          do {
            again = false
            const mail = new Uint8Array(await invoke<ArrayBuffer>('bridge_receive'))
            if (mail.byteLength) receive(mail)
          } while (again)
        } catch (error) {
          console.error('GladOffice could not read bridge messages', error)
        } finally {
          taking = false
        }
      }
      await listen('bridge-mail', () => void take())
      await take()
    },
    send: (lines) => invoke<void>('bridge_send', undefined, encoder.encode(lines)),
  }
}
