// SPDX-License-Identifier: Apache-2.0
// A folder of files as a website in the user's own Cloudflare account: a Worker that is only
// static assets, at its workers.dev address (docs/spec/publish-site.md, 2).
import { toBase64 } from '@gladoffice/platform/base64'
import type { PublishResult } from '@gladoffice/platform/publish-site'
import { isSiteName, type SitePlace } from '@gladoffice/platform/site-place'
import { webFileType } from '@gladoffice/platform/web-file-type'
import { PublishError } from './site'

/** Cloudflare's limits for a free account (docs/spec/publish-site.md, 2) */
const MAX_FILES = 20_000
const MAX_FILE_BYTES = 25 << 20
const TRIES = 4
const REQUEST_MS = 600_000
/** marks the Workers GladOffice made */
const TAG = 'gladoffice'
/** Cloudflare's codes for a token it does not know, some of which come with another status */
const BAD_TOKEN = new Set([1000, 6003, 6111, 9109])

export const CLOUDFLARE_API = 'https://api.cloudflare.com/client/v4'

export interface CloudflareOptions {
  /** the site's files by path, `index.html` at the root */
  files: ReadonlyMap<string, Uint8Array>
  name: string
  token: string
  /** which account; without it the document's, or the only one the token reaches */
  account?: string | undefined
  /** the Worker this document was published as, which it may write over */
  published?: SitePlace | undefined
  /** write over a Worker of that name whoever made it */
  replace?: boolean | undefined
  fetch: typeof fetch
  signal?: AbortSignal | undefined
  onProgress?: ((done: number, total: number) => void) | undefined
  /** the pause before the next try, 1 for the first */
  wait?: (tried: number) => Promise<void>
  api?: string
}

interface Answer<T> {
  result?: T
  errors?: { code?: number; message?: string }[]
}

const seconds = (tried: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, 2 ** (tried - 1) * 1000))

function refusal(status: number, said: Answer<unknown> | undefined): PublishError {
  const error = said?.errors?.[0]
  if (status === 429 || status >= 500) return new PublishError('busy')
  if (status === 401 || BAD_TOKEN.has(error?.code ?? 0)) return new PublishError('token')
  if (status === 403) return new PublishError('permission')
  return new PublishError('refused', error?.message?.slice(0, 300) || `HTTP ${status}`)
}

/**
 * A file's key at Cloudflare: 32 hex digits of its content and its type, as the type a file is
 * served with is stored with the content.
 */
async function keyOf(bytes: Uint8Array, type: string): Promise<string> {
  const kind = new TextEncoder().encode(type)
  const all = new Uint8Array(bytes.length + kind.length)
  all.set(bytes)
  all.set(kind, bytes.length)
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', all))
  return [...hash.subarray(0, 16)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** Puts the files on the web, sending only those Cloudflare does not have. */
export async function publishToCloudflare(options: CloudflareOptions): Promise<PublishResult> {
  const { name, token, published, signal, wait = seconds, api = CLOUDFLARE_API } = options
  const files = new Map(options.files)
  // the export's notes for developers, with the document's own name: not a page of the site
  files.delete('README.md')
  if (!isSiteName(name)) throw new PublishError('name')
  if (!files.has('index.html')) throw new PublishError('empty')
  if (files.size > MAX_FILES) throw new PublishError('too-many')
  for (const [path, bytes] of files)
    if (bytes.length > MAX_FILE_BYTES) throw new PublishError('too-large', path)

  async function once<T>(path: string, init: RequestInit, bearer: string): Promise<T> {
    const limit = AbortSignal.timeout(REQUEST_MS)
    const lost = () => new PublishError(signal?.aborted ? 'cancelled' : 'offline')
    if (signal?.aborted) throw lost()
    const answer = await options
      .fetch(api + path, {
        ...init,
        headers: { ...init.headers, Authorization: `Bearer ${bearer}` },
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        signal: signal ? AbortSignal.any([signal, limit]) : limit,
      })
      .catch(() => {
        throw lost()
      })
    const text = await answer.text().catch(() => {
      throw lost()
    })
    let said: Answer<T> | undefined
    try {
      said = JSON.parse(text) as Answer<T>
    } catch {
      // a proxy's page or a cut answer: the status alone tells
    }
    if (!answer.ok) {
      const error = refusal(answer.status, said)
      // an upload has a key of its own, which lasts an hour: the user's token is not at fault
      if (bearer !== token && error.reason === 'token')
        throw new PublishError('refused', 'the upload took longer than an hour')
      throw error
    }
    if (!said) throw new PublishError('refused', 'an answer that is not JSON')
    return said.result as T
  }

  // every request may be sent again: each one ends in the same state as the first
  async function ask<T>(path: string, init: RequestInit = {}, bearer = token): Promise<T> {
    for (let tried = 1; ; tried++)
      try {
        return await once<T>(path, init, bearer)
      } catch (error) {
        if ((error as PublishError).reason !== 'busy' || tried === TRIES) throw error
        await wait(tried)
      }
  }
  const json = (method: string, body: unknown): RequestInit => ({
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

  async function findAccount(): Promise<string> {
    if (options.account) return options.account
    const accounts = (await ask<{ id: string }[]>('/accounts?per_page=50')) ?? []
    if (accounts.some(({ id }) => id === published?.account)) return published!.account
    if (accounts.length > 1) throw new PublishError('accounts')
    if (!accounts[0]) throw new PublishError('permission')
    return accounts[0].id
  }

  const account = await findAccount()
  const workers = `/accounts/${account}/workers`
  const place: SitePlace = { account, name }

  // asked first: without a workers.dev address of the account the site would have none
  const home = await ask<{ subdomain?: string }>(`${workers}/subdomain`).catch(
    (error: PublishError) => {
      throw error.reason === 'refused' ? new PublishError('no-address') : error
    },
  )
  if (!home?.subdomain) throw new PublishError('no-address')

  const own = published?.account === account && published.name === name
  if (!options.replace) {
    const scripts = await ask<{ id: string; tags?: string[] | null }[]>(`${workers}/scripts`)
    const there = scripts?.find(({ id }) => id === name)
    // a document may come from someone else: its word alone does not cover a Worker of another make
    if (there && !(own && there.tags?.includes(TAG))) throw new PublishError('taken')
  }

  const manifest: Record<string, { hash: string; size: number }> = {}
  const byKey = new Map<string, { bytes: Uint8Array; type: string }>()
  for (const [path, bytes] of files) {
    const type = webFileType(path)
    const hash = await keyOf(bytes, type)
    manifest[`/${path}`] = { hash, size: bytes.length }
    byKey.set(hash, { bytes, type })
  }

  const script = `${workers}/scripts/${name}`
  const session = await ask<{ jwt?: string; buckets?: string[][] }>(
    `${script}/assets-upload-session`,
    json('POST', { manifest }),
  )
  const buckets = (session?.buckets ?? []).filter((keys) => keys.length)
  const total = buckets.flat().length
  let done = 0
  // with nothing to send the session's own token is already the one that ends it
  let ended = total ? undefined : session?.jwt
  options.onProgress?.(0, total)
  for (const keys of buckets) {
    const form = new FormData()
    for (const key of keys) {
      const file = byKey.get(key)
      if (!file) throw new PublishError('refused', 'a file that was not offered is asked for')
      form.append(key, new Blob([toBase64(file.bytes)], { type: file.type }), key)
    }
    const answer = await ask<{ jwt?: string } | null>(
      `${workers}/assets/upload?base64=true`,
      { method: 'POST', body: form },
      session.jwt,
    )
    if (answer?.jwt) ended = answer.jwt
    options.onProgress?.((done += keys.length), total)
  }
  if (!ended) throw new PublishError('refused', 'the upload was not confirmed')

  const form = new FormData()
  const config = {
    html_handling: 'auto-trailing-slash',
    not_found_handling: files.has('404.html') ? '404-page' : 'none',
  }
  form.append(
    'metadata',
    new Blob([JSON.stringify({ assets: { jwt: ended, config }, tags: [TAG] })], {
      type: 'application/json',
    }),
  )
  const placed = (error: PublishError) => {
    error.placed = place
    throw error
  }
  await ask(script, { method: 'PUT', body: form }).catch((error: PublishError) => {
    // without an answer the Worker may have been made
    if (['busy', 'offline', 'cancelled'].includes(error.reason)) placed(error)
    throw error
  })
  const open = json('POST', { enabled: true, previews_enabled: false })
  await ask(`${script}/subdomain`, open).catch(placed)
  return {
    ...place,
    address: `https://${name}.${home.subdomain}.workers.dev`,
    files: files.size,
    uploaded: total,
  }
}
