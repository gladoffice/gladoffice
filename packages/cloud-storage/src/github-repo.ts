// SPDX-License-Identifier: Apache-2.0
// Reading a GitHub repository and committing several files to it at once, with the user's own
// token (docs/spec/publish-site.md, 7).
import { fromBase64, toBase64 } from '@gladoffice/platform/base64'
import { isRepository } from '@gladoffice/platform/github-place'
import { hexDigest, jsonRequest, PublishError, requester } from './site'

const GITHUB_API = 'https://api.github.com'
export const MAX_FILE_BYTES = 100 << 20
/** text that goes inside the tree's own request; the rest is sent file by file */
const MAX_INLINE_BYTES = 5_000_000
/** GitHub allows 80 new objects a minute: a commit with more files to send goes slower */
const FAST_FILES = 60
const FILE = { mode: '100644', type: 'blob' }

export interface RepositoryOptions {
  /** `owner/name` */
  repository: string
  /** the default one when left out */
  branch?: string | undefined
  token: string
  fetch: typeof fetch
  signal?: AbortSignal | undefined
  onProgress?: ((done: number, total: number) => void) | undefined
  wait?: ((seconds: number) => Promise<void>) | undefined
  /** objects sent before, so that a commit that was cut off does not send them again */
  sent?: Set<string> | undefined
}
/** the branch at one commit; `files` holds git's own name of each file's content */
export interface RepositoryState {
  commit: string
  tree: string
  files: Map<string, string>
}
export interface RepositoryFile {
  sha: string
  bytes: Uint8Array
}
/** a file to commit; without `bytes` one whose content the repository has */
export type CommitFile = Pick<RepositoryFile, 'sha'> & Partial<RepositoryFile>

function refusal({ status, headers }: Response, message: string, reading: boolean): PublishError {
  const as = (reason: PublishError['reason'], detail?: string) => new PublishError(reason, detail)
  const spent = headers.get('x-ratelimit-remaining') === '0'
  if (status === 429 || (status === 403 && (spent || /rate limit|abuse/i.test(message)))) {
    const reset = spent ? Number(headers.get('x-ratelimit-reset')) - Date.now() / 1000 : 60
    const pause = Number(headers.get('retry-after')) || Math.max(reset, 1)
    return Object.assign(as('busy'), { pause: Math.ceil(pause) })
  }
  if (status >= 500) return as('busy')
  if (status === 401) return as('token')
  if (/protected branch|rule violation/i.test(message)) return as('protected')
  // no permission of the token's would help: GitHub's own words say what does
  const ruled = /archived|forbids access|SAML|correct authorization credentials/i.test(message)
  // a write the token may not make is "not found" too, such as a workflow without Workflows
  if ((status === 403 && !ruled) || (status === 404 && !reading)) return as('permission')
  if (status === 404) return as('repository')
  return as('refused', message.slice(0, 300) || `HTTP ${status}`)
}

/** requests to GitHub's API with a user's token */
export const githubRequests = (
  options: Pick<RepositoryOptions, 'token' | 'fetch' | 'signal' | 'wait'>,
) =>
  requester({
    ...options,
    api: GITHUB_API,
    headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2026-03-10' },
    refusal: (answer, said, { method }) =>
      refusal(answer, (said as { message?: string } | undefined)?.message ?? '', !method),
  })

/** the repositories a token opens and may write to, those that changed last first; a hundred at most */
export async function repositoriesOf(
  options: Parameters<typeof githubRequests>[0],
): Promise<string[]> {
  const found = await githubRequests(options).ask<
    { full_name: string; permissions?: { push?: boolean } }[]
  >('/user/repos?sort=pushed&per_page=100')
  return found
    .filter(({ full_name, permissions }) => permissions?.push && isRepository(full_name))
    .map(({ full_name }) => full_name)
}

/** a build of a commit, as GitHub names its states */
export interface BuildRun {
  status: string
  conclusion: string | null
  html_url: string
}

/** git's own name of a file's content */
export const blobName = (bytes: Uint8Array): Promise<string> =>
  hexDigest('SHA-1', new TextEncoder().encode(`blob ${bytes.length}\0`), bytes)

/** the bytes as text, or nothing when they are not UTF-8 text */
export function textOf(bytes: Uint8Array): string | undefined {
  if (bytes.includes(0)) return undefined
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    return undefined
  }
}

const moved = (error: unknown) =>
  (error as PublishError).reason === 'refused' &&
  /fast.forward/i.test((error as PublishError).detail ?? '')

/** no such branch, or an empty repository */
const isMissing = (error: unknown) => [404, 409].includes((error as PublishError).status ?? 0)

export async function openRepository(options: RepositoryOptions) {
  const { onProgress, sent = new Set<string>() } = options
  const { token, fetch, signal, wait } = options
  const requests = githubRequests({ token, fetch, signal, wait })
  // a renamed repository answers from its new address
  const get = <T>(path: string) => requests.ask<T>(path, { redirect: 'follow' })
  const send = <T>(method: string, path: string, body: unknown) =>
    requests.ask<T>(path, jsonRequest(method, body))

  const found = await get<{
    id?: unknown
    full_name: string
    default_branch: string
    private?: boolean
    homepage?: string | null
  }>(`/repos/${options.repository}`)
  const repository = isRepository(found.full_name) ? found.full_name : options.repository
  const branch = options.branch ?? found.default_branch
  const git = `/repos/${repository}/git`
  const encoded = branch.split('/').map(encodeURIComponent).join('/')

  const head = () =>
    get<{ object: { sha: string } }>(`${git}/ref/heads/${encoded}`).then(({ object }) => object.sha)
  type First = { path: string; bytes: Uint8Array; message: string }
  async function readHead(first?: First): Promise<string> {
    try {
      return await head()
    } catch (error) {
      const { status } = error as PublishError
      if (status === 404) throw new PublishError('branch')
      if (status !== 409) throw error
    }
    // an empty repository has no branch yet, and only this older endpoint can make the first commit
    if (!first || branch !== found.default_branch) throw new PublishError('branch')
    const { path, bytes, message } = first
    await send('PUT', `/repos/${repository}/contents/${path}`, {
      message,
      content: toBase64(bytes),
    })
    // GitHub may take some seconds to show the branch
    for (const seconds of [1, 2, 4])
      try {
        return await head()
      } catch (error) {
        if (!isMissing(error)) throw error
        await requests.pause(seconds)
      }
    return head().catch((error: unknown) => {
      throw isMissing(error) ? new PublishError('busy') : error
    })
  }

  let justOpened = true

  return {
    /** GitHub's number of it, which stays when it is renamed */
    number: Number.isSafeInteger(found.id) ? (found.id as number) : undefined,
    repository,
    branch,
    /** everybody can read its files */
    open: found.private === false,
    homepage: found.homepage || undefined,

    /**
     * The builds of a commit. Builds of Cloudflare and of GitHub Actions are check runs, which a
     * fine-grained token may not read of a private repository; those of Actions it may.
     */
    async builds(commit: string): Promise<BuildRun[]> {
      const at = `/repos/${repository}`
      try {
        return (await get<{ check_runs: BuildRun[] }>(`${at}/commits/${commit}/check-runs`))
          .check_runs
      } catch (error) {
        if (!/^(?:permission|repository)$/.test((error as PublishError).reason)) throw error
        return (await get<{ workflow_runs: BuildRun[] }>(`${at}/actions/runs?head_sha=${commit}`))
          .workflow_runs
      }
    },

    /** the branch as it is now; `first` is the file that starts an empty repository */
    async read(first?: First): Promise<RepositoryState> {
      const commit = await readHead(first)
      // Renamed, and another one has its name? Asked after the branch: a commit on top of this one is
      // refused by any other repository.
      const { id } = justOpened ? found : await get<{ id?: unknown }>(`/repos/${repository}`)
      if (id !== found.id) throw new PublishError('repository')
      justOpened = false
      const { tree } = await get<{ tree: { sha: string } }>(`${git}/commits/${commit}`)
      const listing = await get<{
        tree: { path: string; type: string; sha: string }[]
        truncated: boolean
      }>(`${git}/trees/${tree.sha}?recursive=1`)
      if (listing.truncated) throw new PublishError('too-many')
      const files = listing.tree.filter(({ type }) => type !== 'tree')
      return { commit, tree: tree.sha, files: new Map(files.map(({ path, sha }) => [path, sha])) }
    },

    /** a file's content by its name in `files` */
    async blob(sha: string): Promise<Uint8Array> {
      const { content } = await get<{ content: string }>(`${git}/blobs/${sha}`)
      return fromBase64(content.replace(/\s/g, ''))
    },

    /**
     * One commit on top of `state`, never forced: it fails when the branch moved since (`retried`).
     * `gone` names files that are in `state`.
     */
    async commit(
      state: RepositoryState,
      { files, gone = [] }: { files: ReadonlyMap<string, CommitFile>; gone?: string[] },
      message: string,
    ): Promise<string> {
      const entries: object[] = gone.map((path) => ({ ...FILE, path, sha: null }))
      const single: [string, RepositoryFile][] = []
      let inline = 0
      for (const [path, { sha, bytes }] of files) {
        if (!bytes) {
          entries.push({ ...FILE, path, sha })
          continue
        }
        const content = inline + bytes.length <= MAX_INLINE_BYTES ? textOf(bytes) : undefined
        if (content === undefined) single.push([path, { sha, bytes }])
        else {
          inline += bytes.length
          entries.push({ ...FILE, path, content })
        }
      }
      let done = 0
      for (const [path, { sha, bytes }] of single) {
        const object = `${repository}:${sha}`
        if (!sent.has(object)) {
          if (single.length > FAST_FILES) await requests.pause(0.8)
          await send('POST', `${git}/blobs`, { content: toBase64(bytes), encoding: 'base64' })
          sent.add(object)
        }
        entries.push({ ...FILE, path, sha })
        onProgress?.(++done, files.size)
      }
      const made = await send<{ sha: string }>('POST', `${git}/trees`, {
        base_tree: state.tree,
        tree: entries,
      })
      const saved = await send<{ sha: string }>('POST', `${git}/commits`, {
        message,
        tree: made.sha,
        parents: [state.commit],
      })
      await send('PATCH', `${git}/refs/heads/${encoded}`, { sha: saved.sha, force: false })
      onProgress?.(files.size, files.size)
      return saved.sha
    },

    /** `work` reads and commits; it runs once more when the branch moved in between */
    async retried<T>(work: () => Promise<T>): Promise<T> {
      try {
        return await work().catch((error: unknown) => {
          if (moved(error)) return work()
          throw error
        })
      } catch (error) {
        throw moved(error) ? new PublishError('busy') : error
      }
    },
  }
}
