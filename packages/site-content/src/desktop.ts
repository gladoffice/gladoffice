// SPDX-License-Identifier: Apache-2.0
// The page's side of the desktop app (docs/spec/site-content.md, 7): its main process
// (apps/desktop/electron/content.ts) runs `githubStore` with the token, which the page never gets.
import { PublishError } from '@gladoffice/cloud-storage/site'
import type { PublishFailure } from '@gladoffice/platform/publish-site'
import { ContentConflict, type Change, type ContentStore } from './store'

export type ContentFailure = PublishFailure | { conflict: string; theirs?: string; sha?: string }

export interface OpenedContent {
  /** names the repository in the other calls, until the page is loaded anew */
  id: number
  repository: string
  branch: string
  files: [path: string, sha: string][]
}

/** `content` is the next `size` bytes of the call's body; none takes the file away */
export interface SentChange {
  path: string
  base: string | null
  size: number | null
}

type Invoke = (command: string, args?: unknown, body?: Uint8Array) => Promise<unknown>

/** `token` only when a person has just written one; else the kept one is used */
export async function desktopStore(
  invoke: Invoke,
  place: { repository: string; branch?: string | undefined; token?: string | undefined },
): Promise<ContentStore> {
  async function ask<T>(command: string, args: object, body?: Uint8Array): Promise<T> {
    const answer = (await invoke(command, args, body)) as T | ContentFailure
    if (answer && typeof answer === 'object') {
      if ('failed' in answer) throw new PublishError(answer.failed, answer.detail)
      if ('conflict' in answer)
        throw new ContentConflict(answer.conflict, answer.theirs, answer.sha)
    }
    return answer as T
  }
  const { id, repository, branch, files } = await ask<OpenedContent>('content_open', { ...place })
  let first: typeof files | undefined = files

  return {
    repository,
    branch,
    async files() {
      const now = first ?? (await ask<typeof files>('content_files', { id }))
      first = undefined
      return new Map(now)
    },
    texts: async (shas) => new Map(await ask<[string, string][]>('content_texts', { id, shas })),
    blob: (sha) => ask<Uint8Array>('content_blob', { id, sha }),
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
      return new Map(await ask<typeof files>('content_save', { id, message, changes: sent }, body))
    },
  }
}
