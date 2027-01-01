// SPDX-License-Identifier: Apache-2.0
// The content of published websites (docs/spec/site-content.md, 7): the page asks for files and saves, this
// process alone has the token and talks to GitHub. A person agrees in the app's own dialog to the first
// save to a repository; that holds until the app closes.
import { repositoriesOf } from '@gladoffice/cloud-storage/github-repo'
import type { SignInKeeper } from '@gladoffice/cloud-storage/sign-in'
import { failureOf, PublishError } from '@gladoffice/cloud-storage/site'
import { isBranchName, isRepository } from '@gladoffice/platform/github-place'
import { CONFIG_FILE } from '@gladoffice/site-content/config'
import type {
  ContentFailure,
  OpenedContent,
  SavedContent,
  SentChange,
} from '@gladoffice/site-content/desktop'
import {
  AT_ONCE,
  ContentConflict,
  githubStore,
  type ContentStore,
} from '@gladoffice/site-content/store'
import type { Confirmation } from './addon'
import { words } from './words'

interface EditorOptions {
  /** Publish's token or sign-in for GitHub is this one's too */
  tokens: Pick<SignInKeeper, 'token' | 'paste' | 'lasting' | 'ended'>
  fetch: typeof fetch
  noNetwork: () => boolean
  confirm: (text: Confirmation) => Promise<boolean>
  /** the system's language, for the dialog */
  language: () => string
  wait?: (seconds: number) => Promise<void>
}

// a name goes into the text of a query
const SHA = /^[0-9a-f]{40}$/

export class ContentEditor {
  private readonly stores = new Map<number, ContentStore>()
  private readonly agreed = new Set<string | number>()
  private opened = 0
  private running = 0
  /** ends what runs now */
  private stop = new AbortController()
  /** ends everything that works with the stores of now, also what waits to try again */
  private life = new AbortController()

  constructor(private readonly options: EditorOptions) {}

  /** the session's guard lets requests out only while a call of the page is served */
  get requesting(): boolean {
    return this.running > 0
  }

  private store(id: number): ContentStore {
    const store = this.stores.get(id)
    if (store) return store
    throw new Error('Refused: this repository is not open.')
  }

  private async served<T>(work: () => Promise<T>, pasted = false): Promise<T | ContentFailure> {
    if (this.options.noNetwork()) return { failed: 'offline' }
    this.running++
    try {
      return await work()
    } catch (error) {
      if (error instanceof ContentConflict) {
        const { path: conflict, theirs, sha } = error
        return {
          conflict,
          ...(theirs === undefined ? {} : { theirs }),
          ...(sha === undefined ? {} : { sha }),
        }
      }
      return failureOf(pasted ? error : await this.options.tokens.ended('github', error))
    } finally {
      this.running--
    }
  }

  /** what each request to GitHub needs, with the token that was given or the kept one */
  private async connection(pasted?: string) {
    const { tokens, noNetwork, wait } = this.options
    const token = pasted || (await tokens.token('github'))
    if (!token) throw new PublishError('token')
    const fetch = tokens.lasting('github', this.options.fetch)
    return {
      token,
      signal: this.life.signal,
      // a call that waits to try again may do so after the network was switched off
      fetch: (async (url: string, init: RequestInit) => {
        if (noNetwork()) throw new Error('offline')
        const signals = [this.stop.signal, ...(init.signal ? [init.signal] : [])]
        return fetch(url, { ...init, signal: AbortSignal.any(signals) })
      }) as typeof globalThis.fetch,
      ...(wait ? { wait } : {}),
    }
  }

  async open(
    repository: string,
    branch: string | null,
    given: string | null,
  ): Promise<OpenedContent | ContentFailure> {
    if (!isRepository(repository)) return { failed: 'name' }
    if (branch !== null && !isBranchName(branch)) return { failed: 'branch' }
    const pasted = given?.trim()
    return this.served(async () => {
      const connection = await this.connection(pasted)
      const store = await githubStore({
        repository,
        ...(branch ? { branch } : {}),
        ...connection,
      })
      const files = [...(await store.files())]
      if (connection.signal.aborted) throw new PublishError('cancelled')
      if (pasted) await this.options.tokens.paste('github', pasted)
      this.stores.set(++this.opened, store)
      const { repository: name, branch: at, number, open, homepage } = store
      return {
        id: this.opened,
        repository: name,
        branch: at,
        number,
        open,
        ...(homepage ? { homepage } : {}),
        files,
      }
    }, !!pasted)
  }

  async save(
    id: number,
    message: string,
    sent: SentChange[],
    body: Uint8Array,
  ): Promise<SavedContent | ContentFailure> {
    const store = this.store(id)
    let at = 0
    const changes = sent.map(({ path, base, size }) => {
      // content never lies in a hidden folder; a workflow does, and it would run. A website that has no
      // .pages.yml gets one; without a base the store writes over none that is there
      const config = path === CONFIG_FILE && base === null && size !== null
      if (!config && path.split('/').some((part) => !part || part.startsWith('.')))
        throw new Error('Refused: not a file of a website.')
      const content = size === null ? undefined : body.subarray(at, (at += size))
      return { path, base: base ?? undefined, content }
    })
    if (at !== body.length) throw new Error('Refused: body is not valid.')
    const { noNetwork, confirm, language } = this.options
    if (noNetwork()) return { failed: 'offline' }
    // another repository may take the name of one that was agreed to
    const agreement = store.number ?? store.repository
    if (!this.agreed.has(agreement)) {
      const word = words(language())
      const agreed = await confirm({
        title: word('contentTitle'),
        message: `${word('contentLead')}\n\n${store.repository}`,
        allow: word('contentAllow'),
        cancel: word('cancel'),
      })
      // closed meanwhile: its page is gone
      if (!agreed || this.stores.get(id) !== store) return { failed: 'cancelled' }
      this.agreed.add(agreement)
    }
    return this.served(async () => {
      const { files, commit } = await store.save(changes, message)
      return { files: [...files], ...(commit ? { commit } : {}) }
    })
  }

  /** ends the requests that run (Work fully offline); what is open stays open */
  cancel(): void {
    this.stop.abort()
    this.stop = new AbortController()
  }

  /** the page is gone, or the token was forgotten */
  close(): void {
    this.life.abort()
    this.life = new AbortController()
    this.stores.clear()
  }

  commands() {
    return {
      content_open: this.open.bind(this),
      content_files: (id: number) => this.served(async () => [...(await this.store(id).files())]),
      content_texts: (id: number, shas: string[]) =>
        this.served(async () => {
          if (shas.length > AT_ONCE || !shas.every((sha) => SHA.test(sha)))
            throw new Error('Refused: shas is not valid.')
          return [...(await this.store(id).texts(shas))]
        }),
      content_blob: (id: number, sha: string) =>
        this.served(() => {
          if (!SHA.test(sha)) throw new Error('Refused: sha is not valid.')
          return this.store(id).blob(sha)
        }),
      content_save: this.save.bind(this),
      content_build: (id: number, commit: string) =>
        this.served(() => {
          if (!SHA.test(commit)) throw new Error('Refused: commit is not valid.')
          return this.store(id).build(commit)
        }),
      content_repositories: (given: string | null) => {
        const pasted = given?.trim()
        return this.served(async () => {
          const connection = await this.connection(pasted)
          const found = await repositoriesOf(connection)
          if (connection.signal.aborted) throw new PublishError('cancelled')
          if (pasted) await this.options.tokens.paste('github', pasted)
          return found
        }, !!pasted)
      },
    }
  }
}
