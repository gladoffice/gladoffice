// SPDX-License-Identifier: Apache-2.0
// What `contentOf` asks of the place a website lies in, and that place at GitHub: all files' names, the
// texts of many files at once, and one commit for each save (docs/spec/site-content.md, 7).
import {
  blobName,
  openRepository,
  textOf,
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

export interface ContentStore {
  repository: string
  branch: string
  files(): Promise<Files>
  /** the texts of up to `AT_ONCE` files, but for those that are long or no UTF-8 */
  texts(shas: string[]): Promise<Map<string, string>>
  blob(sha: string): Promise<Uint8Array>
  /**
   * One commit with all `changes`; answers the files after it. Commits of others in between stay; where
   * one of them touched a file of `changes`, nothing is saved (`ContentConflict`).
   */
  save(changes: Change[], message: string): Promise<Files>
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
        for (const { path, base, content } of changes) {
          const now = state.files.get(path)
          const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content
          const sha = bytes && (await blobName(bytes))
          // saved before, by an answer that was lost
          if (now === sha) continue
          if (now !== base)
            throw new ContentConflict(path, now && textOf(await repository.blob(now)), now)
          if (sha) {
            made.set(path, { sha, bytes })
            files.set(path, sha)
          } else {
            gone.push(path)
            files.delete(path)
          }
        }
        if (made.size || gone.length) await repository.commit(state, { files: made, gone }, message)
        return files
      }),
  }
}
