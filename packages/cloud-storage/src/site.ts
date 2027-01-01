// SPDX-License-Identifier: Apache-2.0
// What the targets of a published website share (docs/spec/publish-site.md, 2): its files, the
// requests and the one error.
import type { PublishFailure, PublishReason } from '@gladoffice/platform/publish-site'
import type { SitePlace } from '@gladoffice/platform/site-place'
import { unzipCapped } from '@gladoffice/platform/unzip-capped'

export class PublishError extends Error {
  /** set once the site may exist there: it is this document's from then on */
  placed?: SitePlace
  /** the answer's status */
  status?: number
  /** the seconds the service asks to wait */
  pause?: number
  constructor(
    readonly reason: PublishReason,
    readonly detail?: string,
  ) {
    super(detail ? `${reason}: ${detail}` : reason)
    this.name = 'PublishError'
  }
}

/** a refusal as the desktop app's page hears it; anything else is a fault and is thrown on */
export function failureOf(error: unknown): PublishFailure {
  if (!(error instanceof PublishError)) throw error
  const { reason: failed, detail, placed } = error
  return { failed, ...(detail ? { detail } : {}), ...(placed ? { placed } : {}) }
}

/** the files of a Website folder export, a zip; the caps are above what any target takes */
export function siteFiles(zip: Uint8Array): Map<string, Uint8Array> {
  const files = unzipCapped(zip, { entry: 2 ** 31, total: 2 ** 31, count: 40_000 })
  return new Map(Object.entries(files).filter(([path]) => !path.endsWith('/')))
}

/** the hash as hex of `parts` one after another */
export async function hexDigest(
  algorithm: 'SHA-1' | 'SHA-256',
  ...parts: Uint8Array[]
): Promise<string> {
  const all = new Uint8Array(await new Blob(parts as Uint8Array<ArrayBuffer>[]).arrayBuffer())
  const hash = new Uint8Array(await crypto.subtle.digest(algorithm, all))
  return [...hash].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

const TRIES = 4
const REQUEST_MS = 600_000
/** a longer pause than this is the user's to wait */
const LONGEST_PAUSE = 120

const sleep = (seconds: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, seconds * 1000))

interface Requests {
  api: string
  token: string
  headers?: Record<string, string>
  fetch: typeof fetch
  signal?: AbortSignal | undefined
  /** replaced in tests */
  wait?: ((seconds: number) => Promise<void>) | undefined
  /** what an answer that is not "ok" means; `said` is its JSON */
  refusal: (answer: Response, said: unknown, init: RequestInit) => PublishError
}

/**
 * Sends to a service with the user's token. A busy service is asked again a few times, so every
 * request must end in the same state when it is sent twice; a lost connection is not.
 */
export function requester({ api, token, headers, fetch, signal, wait = sleep, refusal }: Requests) {
  // `fetch` would refuse the header, which would look like a lost connection
  if (!/^[\x21-\x7e]+$/.test(token)) throw new PublishError('token')
  const lost = () => new PublishError(signal?.aborted ? 'cancelled' : 'offline')
  const stopped = new Promise<void>((resolve) =>
    signal?.addEventListener('abort', () => resolve(), { once: true }),
  )
  const pause = (seconds: number) => Promise.race([wait(seconds), stopped])

  async function once<T>(path: string, init: RequestInit): Promise<T> {
    if (signal?.aborted) throw lost()
    const limit = AbortSignal.timeout(REQUEST_MS)
    let answer: Response
    let text: string
    try {
      answer = await fetch(api + path, {
        redirect: 'error',
        ...init,
        headers: { Authorization: `Bearer ${token}`, ...headers, ...init.headers },
        cache: 'no-store',
        credentials: 'omit',
        signal: signal ? AbortSignal.any([signal, limit]) : limit,
      })
      text = await answer.text()
    } catch (error) {
      // a sign-in that could not be renewed says why itself
      throw error instanceof PublishError && !signal?.aborted ? error : lost()
    }
    let said: unknown
    try {
      said = JSON.parse(text)
    } catch {
      // a proxy's page or a cut answer: the status alone tells
    }
    if (!answer.ok) throw Object.assign(refusal(answer, said, init), { status: answer.status })
    if (!said) throw new PublishError('refused', 'an answer that is not JSON')
    return said as T
  }

  async function ask<T>(path: string, init: RequestInit = {}): Promise<T> {
    for (let tried = 1; ; tried++)
      try {
        return await once<T>(path, init)
      } catch (error) {
        const { reason, pause: seconds = 2 ** (tried - 1) } = error as PublishError
        if (reason !== 'busy' || tried === TRIES || seconds > LONGEST_PAUSE) throw error
        await pause(seconds)
      }
  }
  return { ask, pause }
}

export const jsonRequest = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})
