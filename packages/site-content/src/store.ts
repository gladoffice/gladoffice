// SPDX-License-Identifier: Apache-2.0
// What `contentOf` asks of the place a website lies in, and that place at GitHub: all files' names, the
// texts of many files at once, and one commit for each save (docs/spec/site-content.md, 7).
import {
  blobName,
  openRepository,
  textOf,
  type BuildRun,
  type RepositoryOptions,
} from '@gladoffice/cloud-storage/github-repo'
import { jsonRequest, PublishError, requester } from '@gladoffice/cloud-storage/site'

/** texts of one request; it counts as one of the 5,000 an hour */
export const AT_ONCE = 100

/** the file is another one in the repository than the one that was opened */
export class ContentConflict extends Error {
  constructor(
    readonly path: string,
    /** its text now; none when it is gone or no text */
    readonly theirs: string | undefined,
    /** git's name of what is there now, the base of the next try */
    readonly sha: string | undefined,
  ) {
    super(`changed meanwhile: ${path}`)
    this.name = 'ContentConflict'
  }
}

export interface Change {
  path: string
  /** git's name of the file as it was opened; none for a new one */
  base?: string | undefined
  /** none takes the file away */
  content?: string | Uint8Array | undefined
}

/** git's name of each file's content, by path */
export type Files = Map<string, string>

/** how far the website is with a commit; none: no build of it is known */
export interface Build {
  state: 'none' | 'building' | 'live' | 'failed'
  /** the page of the one that brought nothing to the website */
  page?: string
}

export function buildOf(runs: BuildRun[]): Build {
  if (!runs.length) return { state: 'none' }
  const ended = (how: RegExp) => runs.find(({ conclusion }) => how.test(conclusion ?? ''))
  const failed = ended(/failure|timed_out|cancelled/)
  if (!failed && runs.some(({ status }) => status !== 'completed')) return { state: 'building' }
  // a check that was skipped says nothing beside a build that succeeded
  if (!failed && ended(/success/)) return { state: 'live' }
  return { state: 'failed', page: (failed ?? runs[0]!).html_url }
}

export interface ContentStore {
  repository: string
  branch: string
  /** GitHub's number of the repository, which stays when it is renamed */
  number?: number | undefined
  /** everybody can read its files, drafts too */
  open: boolean
  /** the address the repository gives for its website */
  homepage?: string | undefined
  files(): Promise<Files>
  /** the texts of up to `AT_ONCE` files, but for those that are long or no UTF-8 */
  texts(shas: string[]): Promise<Map<string, string>>
  blob(sha: string): Promise<Uint8Array>
  /**
   * One commit with all `changes`; answers its name (none when there was nothing to save) and the files
   * after it. Commits of others in between stay; where one of them touched a file of `changes`, nothing
   * is saved (`ContentConflict`).
   */
  save(changes: Change[], message: string): Promise<{ files: Files; commit?: string | undefined }>
  /** refused where the token may not read them */
  build(commit: string): Promise<Build>
}

export async function githubStore(options: RepositoryOptions): Promise<ContentStore> {
  const repository = await openRepository(options)
  const graph = requester({
    api: 'https://api.github.com',
    token: options.token,
    fetch: options.fetch,
    signal: options.signal,
    wait: options.wait,
    refusal: ({ status }) =>
      new PublishError(
        status === 401
          ? 'token'
          : status === 403 || status === 429 || status >= 500
            ? 'busy'
            : 'refused',
      ),
  })
  const [owner, name] = repository.repository.split('/')

  return {
    repository: repository.repository,
    branch: repository.branch,
    number: repository.number,
    open: repository.open,
    homepage: repository.homepage,
    build: async (commit) => buildOf(await repository.builds(commit)),
    files: async () => (await repository.read()).files,
    blob: (sha) => repository.blob(sha),

    async texts(shas) {
      const fields = shas.map((sha, i) => `f${i}: object(oid: "${sha}") { ... on Blob { text } }`)
      const query = `query ($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${fields.join(' ')} } }`
      const { data } = await graph.ask<{
        data?: { repository?: Record<string, { text?: string | null } | null> | null }
      }>('/graphql', jsonRequest('POST', { query, variables: { owner, name } }))
      // GitHub says so with status 200 when its limit is spent
      if (!data?.repository) throw new PublishError('busy')
      const texts = new Map<string, string>()
      for (const [i, sha] of shas.entries()) {
        const text = data.repository[`f${i}`]?.text
        // GitHub cuts long texts and mends broken ones: only the file's own text has its name
        if (typeof text === 'string' && (await blobName(new TextEncoder().encode(text))) === sha)
          texts.set(sha, text)
      }
      return texts
    },

    save: (changes, message) =>
      repository.retried(async () => {
        const state = await repository.read()
        const files = new Map(state.files)
        const made = new Map<string, { sha: string; bytes: Uint8Array }>()
        const gone: string[] = []
        const wanted = await Promise.all(
          changes.map(async ({ path, base, content }) => {
            const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content
            return { path, base, bytes, sha: bytes && (await blobName(bytes)) }
          }),
        )
        // saved before, by an answer that was lost
        if (wanted.every(({ path, sha }) => files.get(path) === sha)) return { files }
        for (const { path, base, bytes, sha } of wanted) {
          const now = state.files.get(path)
          // one that should go and is gone already was taken away or renamed by another person
          if (now === sha && (sha || !base)) continue
          if (now !== base)
            throw new ContentConflict(path, now && textOf(await repository.blob(now)), now)
          if (bytes && sha) {
            made.set(path, { sha, bytes })
            files.set(path, sha)
          } else {
            gone.push(path)
            files.delete(path)
          }
        }
        const commit = await repository.commit(state, { files: made, gone }, message)
        return { files, commit }
      }),
  }
}
