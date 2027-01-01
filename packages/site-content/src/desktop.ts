// SPDX-License-Identifier: Apache-2.0
// The page's side of the desktop app (docs/spec/site-content.md, 7): its main process
// (apps/desktop/electron/content.ts) runs `githubStore` with the token, which the page never gets.
import { PublishError } from '@gladoffice/cloud-storage/site'
import type { PublishFailure } from '@gladoffice/platform/publish-site'
import { ContentConflict, type Build, type Change, type ContentStore } from './store'

export type ContentFailure = PublishFailure | { conflict: string; theirs?: string; sha?: string }

export interface OpenedContent {
  /** names the repository in the other calls, until the page is loaded anew */
  id: number
  repository: string
  branch: string
  /** `ContentStore.number` */
  number?: number | undefined
  open: boolean
  homepage?: string | undefined
  files: [path: string, sha: string][]
}
export interface SavedContent {
  files: OpenedContent['files']
  commit?: string | undefined
}

/** `content` is the next `size` bytes of the call's body; none takes the file away */
export interface SentChange {
  path: string
  base: string | null
  size: number | null
}

type Invoke = (command: string, args?: unknown, body?: Uint8Array) => Promise<unknown>

async function asked<T>(answered: Promise<unknown>): Promise<T> {
  const answer = (await answered) as T | ContentFailure
  if (answer && typeof answer === 'object') {
    if ('failed' in answer) throw new PublishError(answer.failed, answer.detail)
    if ('conflict' in answer) throw new ContentConflict(answer.conflict, answer.theirs, answer.sha)
  }
  return answer as T
}

/** the repositories a token opens: one a person has just written, else the kept one */
export const desktopRepositories = (invoke: Invoke, token?: string): Promise<string[]> =>
  asked(invoke('content_repositories', { token }))

/** `token` only when a person has just written one; else the kept one is used */
export async function desktopStore(
  invoke: Invoke,
  place: { repository: string; branch?: string | undefined; token?: string | undefined },
): Promise<ContentStore> {
  const ask = <T>(command: string, args: object, body?: Uint8Array) =>
    asked<T>(invoke(command, args, body))
  const opened = await ask<OpenedContent>('content_open', { ...place })
  const { repository, branch, number, open, homepage, files } = opened
  let { id } = opened
  let first: typeof files | undefined = files
  /** a call for what is open; Forget token closed it, and another token may be kept since */
  async function call<T>(command: string, args: object, body?: Uint8Array): Promise<T> {
    try {
      return await ask<T>(command, { id, ...args }, body)
    } catch (error) {
      if (!/this repository is not open/.test(String(error))) throw error
      const again = await ask<OpenedContent>('content_open', { repository, branch })
      // another repository has the name by now
      if (again.number !== number) throw new PublishError('repository')
      id = again.id
      return ask<T>(command, { id, ...args }, body)
    }
  }

  return {
    repository,
    branch,
    number,
    open,
    homepage,
    build: (commit) => call<Build>('content_build', { commit }),
    async files() {
      const now = first ?? (await call<typeof files>('content_files', {}))
      first = undefined
      return new Map(now)
    },
    texts: async (shas) => new Map(await call<[string, string][]>('content_texts', { shas })),
    blob: (sha) => call<Uint8Array>('content_blob', { sha }),
    async save(changes: Change[], message) {
      const parts = changes.map(({ content }) =>
        typeof content === 'string' ? new TextEncoder().encode(content) : content,
      )
      const sent = changes.map(({ path, base }, i): SentChange => ({
        path,
        base: base ?? null,
        size: parts[i]?.length ?? null,
      }))
      const body = new Uint8Array(parts.reduce((sum, part) => sum + (part?.length ?? 0), 0))
      let at = 0
      for (const part of parts) {
        if (part) body.set(part, at)
        at += part?.length ?? 0
      }
      const saved = await call<SavedContent>('content_save', { message, changes: sent }, body)
      return { files: new Map(saved.files), commit: saved.commit }
    },
  }
}
