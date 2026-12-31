// SPDX-License-Identifier: Apache-2.0
// The content of a repository at GitHub: what is in it, the texts of many files at once, and one
// commit for each save (docs/spec/site-content.md, 7).
import {
  blobName,
  openRepository,
  textOf,
  type RepositoryOptions,
} from '@gladoffice/cloud-storage/github-repo'
import { jsonRequest, PublishError, requester } from '@gladoffice/cloud-storage/site'
import { CONFIG_FILE, readConfig, type SiteConfig } from './config'
import { DataError } from './yaml-edit'

/** files of one GraphQL request; it counts as one of the 5,000 an hour */
const AT_ONCE = 100
/** a list reads this many texts; further entries go by their files' names */
export const MAX_TEXTS = 5000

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

export async function openContent(options: RepositoryOptions) {
  const repository = await openRepository(options)
  let { files } = await repository.read()
  const texts = new Map<string, string>()

  /** a file's text and git's name of it, the `base` of a change; none when it is not there */
  async function read(path: string): Promise<{ text: string; sha: string } | undefined> {
    const sha = files.get(path)
    if (!sha) return undefined
    const text = texts.get(sha) ?? textOf(await repository.blob(sha))
    if (text === undefined) throw new DataError(`${path} is no UTF-8 text.`)
    texts.set(sha, text)
    return { text, sha }
  }

  async function conflict(path: string, now: string | undefined): Promise<ContentConflict> {
    const bytes = now && !texts.has(now) ? await repository.blob(now) : undefined
    return new ContentConflict(path, bytes ? textOf(bytes) : texts.get(now ?? ''), now)
  }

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

  /** the texts of `shas`, but for those that are long or no UTF-8 */
  async function readMany(shas: string[]): Promise<void> {
    const fields = shas.map((sha, i) => `f${i}: object(oid: "${sha}") { ... on Blob { text } }`)
    const query = `query ($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${fields.join(' ')} } }`
    const { data } = await graph.ask<{
      data?: { repository?: Record<string, { text?: string | null } | null> | null }
    }>('/graphql', jsonRequest('POST', { query, variables: { owner, name } }))
    // GitHub says so with status 200 when its limit is spent
    if (!data?.repository) throw new PublishError('busy')
    for (const [i, sha] of shas.entries()) {
      const text = data.repository[`f${i}`]?.text
      // GitHub cuts long texts and mends broken ones: only the file's own text has its name
      if (typeof text === 'string' && (await blobName(new TextEncoder().encode(text))) === sha)
        texts.set(sha, text)
    }
  }

  return {
    repository: repository.repository,
    branch: repository.branch,

    paths: (): string[] => [...files.keys()],
    /** git's name of a file's content: the `base` of a change */
    shaOf: (path: string): string | undefined => files.get(path),
    read,

    /** the repository as it is now */
    async refresh(): Promise<void> {
      ;({ files } = await repository.read())
    },

    /** none when the repository has no `.pages.yml` */
    async config(): Promise<SiteConfig | undefined> {
      const found = await read(CONFIG_FILE)
      return found && readConfig(found.text)
    },

    /** a text that is here already, for `rowsOf` */
    textAt: (path: string): string | undefined => texts.get(files.get(path) ?? ''),

    /** fetches what `textAt` answers; `onRead` after each part */
    async load(paths: string[], onRead?: () => void): Promise<void> {
      const missing = [...new Set(paths.map((path) => files.get(path)))]
        .filter((sha) => sha !== undefined && !texts.has(sha))
        .slice(0, MAX_TEXTS) as string[]
      for (let i = 0; i < missing.length; i += AT_ONCE) {
        await readMany(missing.slice(i, i + AT_ONCE))
        onRead?.()
      }
    },

    /**
     * One commit with all `changes`. Commits of others in between stay; where one of them touched a
     * file of `changes`, nothing is saved (`ContentConflict`).
     */
    save: (changes: Change[], message: string): Promise<void> =>
      repository.retried(async () => {
        const state = await repository.read()
        // the checks go by `state`: a `refresh` that began before may put older files here
        files = state.files
        const made = new Map<string, { sha: string; bytes: Uint8Array }>()
        const gone: string[] = []
        for (const { path, base, content } of changes) {
          const now = state.files.get(path)
          if (content === undefined) {
            if (now === undefined) continue
            if (now !== base) throw await conflict(path, now)
            gone.push(path)
            continue
          }
          const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content
          const sha = await blobName(bytes)
          // saved before, by an answer that was lost
          if (now === sha) continue
          if (now !== base) throw await conflict(path, now)
          made.set(path, { sha, bytes })
        }
        if (made.size || gone.length) await repository.commit(state, { files: made, gone }, message)
        files = new Map(state.files)
        for (const path of gone) files.delete(path)
        for (const [path, { sha, bytes }] of made) {
          files.set(path, sha)
          const text = textOf(bytes)
          if (text !== undefined) texts.set(sha, text)
        }
      }),
  }
}
export type OpenContent = Awaited<ReturnType<typeof openContent>>
