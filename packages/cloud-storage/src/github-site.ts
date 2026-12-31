// SPDX-License-Identifier: Apache-2.0
// A website as one commit in the user's own GitHub repository, from which Cloudflare publishes it
// (docs/spec/publish-site.md, 7).
import { fromBase64, toBase64 } from '@gladoffice/platform/base64'
import {
  isBranchName,
  isFolderPath,
  isRepository,
  siteWorkerName,
  type GithubSite,
} from '@gladoffice/platform/github-place'
import type { GithubPublished } from '@gladoffice/platform/publish-site'
import { LIST, projectFiles, WRANGLER } from './github-project'
import { PublishError } from './site'

export const GITHUB_API = 'https://api.github.com'

const MAX_FILE_BYTES = 100 << 20
/** text that goes inside the tree's own request; the rest is sent file by file */
const MAX_INLINE_BYTES = 5_000_000
const TRIES = 4
const REQUEST_MS = 600_000
/** GitHub may ask for a pause; a longer one is the user's to wait */
const LONGEST_PAUSE = 120
/** GitHub allows 80 new objects a minute: a site with more files to send goes slower */
const FAST_FILES = 60

/** what GitHub itself puts into a new repository: no one's project */
const STARTER = /^(?:readme|license|\.gitignore|\.gitattributes)(?:\.\w+)?$/i

/** what the repository keeps of the site, so that only its files are ever replaced or removed */
interface SiteList {
  document: string
  files: string[]
  /** the wrangler.jsonc as it was written: one the user changed since is the user's */
  config?: string
}
interface Entry {
  path: string
  type: string
  sha: string
}

export interface GithubOptions {
  /** the Website folder export, or with `site.astro` the Astro project */
  files: ReadonlyMap<string, Uint8Array>
  site: GithubSite
  /** the document's id: its own site it may replace */
  document: string
  token: string
  /** where this document was published before */
  published?: GithubSite | undefined
  /** take the place of another document's site; other files are never replaced */
  replace?: boolean | undefined
  fetch: typeof fetch
  signal?: AbortSignal | undefined
  onProgress?: ((done: number, total: number) => void) | undefined
  wait?: ((seconds: number) => Promise<void>) | undefined
  /** objects sent before, so that a publish that was cut off does not send them again */
  sent?: Set<string> | undefined
}

type Refusal = PublishError & { status?: number; pause?: number }

const sleep = (seconds: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, seconds * 1000))

function refusal(answer: Response, message: string, reading: boolean): Refusal {
  const { status, headers } = answer
  const as = (reason: PublishError['reason'], detail?: string, pause?: number): Refusal =>
    Object.assign(new PublishError(reason, detail), { status, ...(pause ? { pause } : {}) })
  const spent = headers.get('x-ratelimit-remaining') === '0'
  if (status === 429 || (status === 403 && (spent || /rate limit|abuse/i.test(message)))) {
    const reset = spent ? Number(headers.get('x-ratelimit-reset')) - Date.now() / 1000 : 60
    return as(
      'busy',
      undefined,
      Math.ceil(Number(headers.get('retry-after')) || Math.max(reset, 1)),
    )
  }
  if (status >= 500) return as('busy')
  if (status === 401) return as('token')
  if (/protected branch|rule violation/i.test(message)) return as('protected')
  // a write the token may not make is "not found" too, such as a workflow without Workflows
  if (status === 403 || (status === 404 && !reading)) return as('permission')
  if (status === 404) return as('repository')
  return as('refused', message.slice(0, 300) || `HTTP ${status}`)
}

/** git's own name of a file's content */
async function blobName(bytes: Uint8Array): Promise<string> {
  const head = new TextEncoder().encode(`blob ${bytes.length}\0`)
  const all = new Uint8Array(head.length + bytes.length)
  all.set(head)
  all.set(bytes, head.length)
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-1', all))
  return [...hash].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

function textOf(bytes: Uint8Array): string | undefined {
  if (bytes.includes(0)) return undefined
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    return undefined
  }
}

function readList(text: string | undefined): SiteList | undefined {
  try {
    const list = JSON.parse(text ?? '') as SiteList
    const well = typeof list.document === 'string' && Array.isArray(list.files)
    return well && list.files.every((path) => typeof path === 'string') ? list : undefined
  } catch {
    return undefined
  }
}

const samePlace = (a: GithubSite, b: GithubSite) =>
  a.repository.toLowerCase() === b.repository.toLowerCase() &&
  a.branch === b.branch &&
  (a.folder ?? '') === (b.folder ?? '')

/** Commits the site to its branch, sending only what the repository does not have. */
export async function publishToGithub(options: GithubOptions): Promise<GithubPublished> {
  const { token, signal, onProgress, wait = sleep, sent = new Set<string>() } = options
  const asked = options.site
  if (!isRepository(asked.repository)) throw new PublishError('name')
  if (asked.branch !== undefined && !isBranchName(asked.branch)) throw new PublishError('branch')
  if (asked.folder !== undefined && !isFolderPath(asked.folder)) throw new PublishError('folder')
  if (!options.files.has(asked.astro ? 'package.json' : 'index.html'))
    throw new PublishError('empty')
  for (const [path, bytes] of options.files)
    if (bytes.length > MAX_FILE_BYTES) throw new PublishError('too-large', path)

  async function once<T>(method: string, path: string, body?: unknown): Promise<T> {
    const limit = AbortSignal.timeout(REQUEST_MS)
    const lost = () => new PublishError(signal?.aborted ? 'cancelled' : 'offline')
    if (signal?.aborted) throw lost()
    try {
      const answer = await options.fetch(GITHUB_API + path, {
        method,
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${token}`,
          'X-GitHub-Api-Version': '2026-03-10',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        cache: 'no-store',
        credentials: 'omit',
        // a renamed repository answers from its new address
        redirect: method === 'GET' ? 'follow' : 'error',
        signal: signal ? AbortSignal.any([signal, limit]) : limit,
      })
      const said = (await answer.json().catch((error: unknown) => {
        if (error instanceof SyntaxError) return {}
        throw error
      })) as { message?: string }
      if (!answer.ok) throw refusal(answer, said.message ?? '', method === 'GET')
      return said as T
    } catch (error) {
      throw error instanceof PublishError ? error : lost()
    }
  }
  const stopped = new Promise<void>((resolve) =>
    signal?.addEventListener('abort', () => resolve(), { once: true }),
  )
  const pause = (seconds: number) => Promise.race([wait(seconds), stopped])
  // every request may be sent again: each one ends in the same state as the first
  async function ask<T>(method: string, path: string, body?: unknown): Promise<T> {
    for (let tried = 1; ; tried++)
      try {
        return await once<T>(method, path, body)
      } catch (error) {
        const { reason, pause: seconds = 2 ** (tried - 1) } = error as Refusal
        if (reason !== 'busy' || tried === TRIES || seconds > LONGEST_PAUSE) throw error
        await pause(seconds)
      }
  }

  const found = await ask<{ full_name: string; default_branch: string; html_url: string }>(
    'GET',
    `/repos/${asked.repository}`,
  )
  const repository = isRepository(found.full_name) ? found.full_name : asked.repository
  const branch = asked.branch ?? found.default_branch
  const site: GithubSite = {
    repository,
    branch,
    ...(asked.folder ? { folder: asked.folder } : {}),
    ...(asked.astro ? { astro: true } : {}),
    ...(asked.actions ? { actions: true } : {}),
  }
  const git = `/repos/${repository}/git`
  const base = site.folder ? `${site.folder}/` : ''
  const encoded = branch.split('/').map(encodeURIComponent).join('/')

  const head = () =>
    ask<{ object: { sha: string } }>('GET', `${git}/ref/heads/${encoded}`).then(
      ({ object }) => object.sha,
    )
  async function readHead(): Promise<string> {
    try {
      return await head()
    } catch (error) {
      const { status } = error as Refusal
      if (status === 404) throw new PublishError('branch')
      if (status !== 409) throw error
    }
    // an empty repository has no branch yet, and only this older endpoint can make the first commit
    if (branch !== found.default_branch) throw new PublishError('branch')
    const empty: SiteList = { document: options.document, files: [] }
    await ask('PUT', `/repos/${repository}/contents/${base}${LIST}`, {
      message: MESSAGE,
      content: toBase64(new TextEncoder().encode(JSON.stringify(empty))),
    })
    return head()
  }

  async function commit(): Promise<GithubPublished> {
    const parent = await readHead()
    const { tree } = await ask<{ tree: { sha: string } }>('GET', `${git}/commits/${parent}`)
    const listing = await ask<{ tree: Entry[]; truncated: boolean }>(
      'GET',
      `${git}/trees/${tree.sha}?recursive=1`,
    )
    if (listing.truncated) throw new PublishError('too-many')
    const present = new Map(
      listing.tree.filter(({ type }) => type !== 'tree').map(({ path, sha }) => [path, sha]),
    )

    const kept = present.get(base + LIST)
    const list = kept
      ? readList(
          await ask<{ content: string }>('GET', `${git}/blobs/${kept}`).then(({ content }) =>
            textOf(fromBase64(content.replace(/\s/g, ''))),
          ),
        )
      : undefined
    const inside = [...present.keys()].filter((path) => path.startsWith(base))
    const theirs = inside.find((path) => !STARTER.test(path.slice(base.length)))
    if (!list && theirs) throw new PublishError('content', theirs)
    // a file where the site's folder should be
    const above = site.folder?.split('/').map((_, at, parts) => parts.slice(0, at + 1).join('/'))
    const blocked = above?.find((path) => present.has(path))
    if (blocked) throw new PublishError('content', blocked)
    const own =
      list?.document === options.document ||
      (options.published && samePlace(options.published, site))
    if (list && !own && !options.replace) throw new PublishError('taken')

    const worker = siteWorkerName(site)
    const project = projectFiles(options.files, site, worker)
    const listed = new Set(list?.files)
    const wanted = new Map<string, { sha: string; bytes: Uint8Array }>()
    for (const [path, bytes] of project.files) {
      if (present.has(path) && !listed.has(path)) {
        if (STARTER.test(path.slice(base.length))) continue
        throw new PublishError('content', path)
      }
      wanted.set(path, { sha: await blobName(bytes), bytes })
    }
    const next: SiteList = { document: options.document, files: [...wanted.keys()].sort() }

    const config = base + WRANGLER
    const other = ['wrangler.toml', 'wrangler.json'].some((name) => present.has(base + name))
    const before = present.get(config)
    const ours = !other && (!before || before === list?.config)
    if (ours) {
      const sha = await blobName(project.config)
      wanted.set(config, { sha, bytes: project.config })
      next.config = sha
    }
    const bytes = new TextEncoder().encode(`${JSON.stringify(next, null, 2)}\n`)
    wanted.set(base + LIST, { sha: await blobName(bytes), bytes })

    const changed = [...wanted].filter(([path, { sha }]) => present.get(path) !== sha)
    const gone = [...listed].filter((path) => present.has(path) && !wanted.has(path))
    const result: GithubPublished = {
      site,
      address: `https://github.com/${repository}`,
      ...(ours ? { worker } : {}),
      files: options.files.size,
      uploaded: changed.length,
    }
    onProgress?.(0, changed.length)
    if (!changed.length && !gone.length) return result

    const entries: object[] = gone.map((path) => ({ ...FILE, path, sha: null }))
    const single: [string, { sha: string; bytes: Uint8Array }][] = []
    let inline = 0
    for (const [path, file] of changed) {
      const content =
        inline + file.bytes.length <= MAX_INLINE_BYTES ? textOf(file.bytes) : undefined
      if (content === undefined) single.push([path, file])
      else {
        inline += file.bytes.length
        entries.push({ ...FILE, path, content })
      }
    }
    let done = 0
    for (const [path, { sha, bytes }] of single) {
      const object = `${repository}:${sha}`
      if (!sent.has(object)) {
        if (single.length > FAST_FILES) await pause(0.8)
        await ask('POST', `${git}/blobs`, { content: toBase64(bytes), encoding: 'base64' })
        sent.add(object)
      }
      entries.push({ ...FILE, path, sha })
      onProgress?.(++done, changed.length)
    }
    const made = await ask<{ sha: string }>('POST', `${git}/trees`, {
      base_tree: tree.sha,
      tree: entries,
    })
    const saved = await ask<{ sha: string }>('POST', `${git}/commits`, {
      message: MESSAGE,
      tree: made.sha,
      parents: [parent],
    })
    await ask('PATCH', `${git}/refs/heads/${encoded}`, { sha: saved.sha, force: false })
    onProgress?.(changed.length, changed.length)
    return { ...result, commit: saved.sha }
  }

  const moved = (error: unknown) =>
    (error as PublishError).reason === 'refused' &&
    /fast.forward/i.test((error as PublishError).detail ?? '')
  return commit()
    .catch((error: unknown) => {
      if (moved(error)) return commit()
      throw error
    })
    .catch((error: unknown) => {
      throw moved(error) ? new PublishError('busy') : error
    })
}

const FILE = { mode: '100644', type: 'blob' }
const MESSAGE = 'Update the website from GladOffice'
