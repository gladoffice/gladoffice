// SPDX-License-Identifier: Apache-2.0
// The opened website (docs/spec/site-content.md, 1 and 7). It stays open while the app runs: the page
// in Home's place goes away with each change of tab.
import { PublishError } from '@gladoffice/cloud-storage/site'
import { IndexedDbStorage } from '@gladoffice/platform'
import { electron } from '@gladoffice/platform/desktop-window'
import { repositoryIn } from '@gladoffice/platform/github-place'
import { githubToken, keepGithubToken } from '@gladoffice/platform/github-token'
import {
  CONFIG_FILE,
  contentsOf,
  type Collection,
  type Media,
  type SingleFile,
  type SiteConfig,
} from '@gladoffice/site-content/config'
import { desktopStore } from '@gladoffice/site-content/desktop'
import type { Proposal } from '@gladoffice/site-content/detect'
import { draftsOf, type Draft } from '@gladoffice/site-content/drafts'
import { DataError } from '@gladoffice/site-content/entry'
import { inputFiles } from '@gladoffice/platform/browser'
import { mediaAddress, newMediaPath } from '@gladoffice/site-content/files'
import { pictureReader, type Added } from '@gladoffice/site-content/preview'
import { ContentConflict, contentOf, openContent } from '@gladoffice/site-content/repository'
import type { Change } from '@gladoffice/site-content/store'
import { SvelteSet } from 'svelte/reactivity'
import { formatBytes } from '../file-kind'
import { currentLang } from '../i18n/runtime.svelte'
import { notify } from '../lib/notices.svelte'
import { t } from './strings'

interface Place {
  repository: string
  branch?: string | undefined
}

/** what the page's address says: the place, the collection, file or library in it, and an entry */
export interface View extends Place {
  at?: string | undefined
  /** a file; '' is a new entry */
  entry?: string | undefined
  /** the entry a new one starts from */
  from?: string | undefined
}

const NAMES = ['repository', 'branch', 'at', 'entry', 'from'] as const

export function viewIn(query: string): View {
  const params = new URLSearchParams(query)
  const view = Object.fromEntries(NAMES.map((name) => [name, params.get(name) ?? undefined]))
  return { ...view, repository: repositoryIn(params.get('repository') ?? '') }
}

export function addressOf(view: View): string {
  const params = new URLSearchParams()
  for (const name of NAMES) if (view[name] !== undefined) params.set(name, view[name])
  return `#/content?${params}`
}

/** a failure in the person's words; none when they stopped it themselves */
export function failureText(error: unknown): string | undefined {
  if (error instanceof DataError) return t('failed', { error: error.message })
  if (!(error instanceof PublishError)) return t('failed', { error: String(error) })
  const { reason, detail = '' } = error
  switch (reason) {
    case 'cancelled':
      return undefined
    case 'name':
      return t('failedName')
    case 'branch':
      return t('failedBranch')
    case 'token':
      return t('failedToken')
    case 'permission':
      return `${t('failedPermission')} ${t('tokenNote')}`
    case 'repository':
      return t('failedRepository')
    case 'protected':
      return t('failedProtected')
    case 'too-large':
      return t('failedTooLarge', { file: detail })
    case 'too-many':
      return t('failedTooMany')
    case 'busy':
      return t('failedBusy')
    case 'offline':
      return t('failedOffline')
    default:
      return t('failed', { error: detail || reason })
  }
}

/** what the drafts that were set aside in a conflict are called, before their time; no path has a line end */
export const asideOf = (entry: string) => `aside\n${entry}\n`

/** the drafts of new entries that this tab has until it closes */
const held = new Set<string>()
/** whether a draft is this tab's, or becomes it: no other tab has it */
async function hold(name: string): Promise<boolean> {
  if (held.has(name) || !navigator.locks) return true
  const got = await new Promise<boolean>((resolve) => {
    const keep = (lock: Lock | null) => {
      resolve(!!lock)
      return lock ? new Promise<void>(() => {}) : undefined
    }
    navigator.locks.request(name, { ifAvailable: true }, keep).catch(() => resolve(true))
  })
  if (got) held.add(name)
  return got
}

export class Site {
  /** counts what was read or saved: who shows it reads this */
  private seen = $state(0)
  /** why GitHub turned the token down: the page asks for another one */
  refused = $state<string>()
  /** the entries with a draft on this device */
  readonly drafted = new SvelteSet<string>()
  readonly drafts
  readonly contents: (Collection | SingleFile)[]
  readonly picture
  /** the entry that was open writes its draft; the next one waits for it */
  leaving: Promise<void> = Promise.resolve()
  /** the last save of each entry: one that opens waits for its own */
  readonly saves = new Map<string, Promise<unknown>>()
  /** its path, where the list goes back to */
  left: string | undefined

  constructor(
    private readonly store: Awaited<ReturnType<typeof contentOf>>,
    readonly config: SiteConfig,
    readonly token: string | undefined,
    /** the name it was opened by: GitHub answers a renamed repository's old one too */
    readonly asked: string,
  ) {
    this.drafts = draftsOf(
      new IndexedDbStorage('gladoffice-content-v1'),
      store.repository,
      store.branch,
    )
    this.contents = contentsOf(config.items)
    this.picture = pictureReader(store, config.media)
    void this.drafts.all().then(
      (all) => all.forEach(({ entry }) => this.drafted.add(entry)),
      () => {},
    )
  }

  /** the drafts of an entry, those that were set aside too */
  draftsFor(path: string): string[] {
    return [...this.drafted].filter((each) => each === path || each.startsWith(asideOf(path)))
  }

  /** what the draft of a new entry is called: one that no other tab has, or a name of its own */
  async newDraft(collection: string, from: string | undefined, all: Draft[]): Promise<string> {
    const { repository, branch } = this.place
    const name = `new:${collection}\n${from ?? ''}`
    const left = all.map(({ entry }) => entry).filter((each) => `${each}\n`.startsWith(`${name}\n`))
    const own = `${name}\n${crypto.randomUUID()}`
    for (const each of [...left, name, own])
      if (await hold(`gladoffice-content\n${repository}\n${branch}\n${each}`)) return each
    return own
  }

  forget(draft: string): void {
    this.drafted.delete(draft)
    void this.drafts.remove(draft).catch(() => {})
  }
  /** the drafts of an entry go along with its new name, and those of its copies */
  async rename(from: string, to: string): Promise<void> {
    // a path is all of a line of their names
    const keys = [...this.drafted].filter((each) => each.split('\n').includes(from))
    for (const key of keys) {
      const lines = key.split('\n').map((line) => (line === from ? to : line))
      const entry = lines.join('\n')
      const draft = await this.drafts.get(key)
      if (!draft) continue
      this.drafts.keep({ ...draft, entry }, sayFailure)
      this.drafted.add(entry)
    }
    await this.drafts.flush()
    for (const key of keys) this.forget(key)
  }

  get place(): Place {
    const { repository, branch } = this.store
    return { repository, branch }
  }

  /** the content; read inside a component it follows what is read and saved */
  get content() {
    void this.seen
    return this.store
  }

  async refresh(): Promise<void> {
    await this.store.refresh()
    this.seen++
  }

  load(paths: string[]): Promise<void> {
    return this.store.load(paths, () => this.seen++)
  }

  async save(changes: Change[], message: string): Promise<void> {
    try {
      await this.store.save(changes, message)
    } finally {
      this.seen++
    }
  }

  /**
   * A file the person picks goes into a library: with the next save of `form`, or at once.
   * Its address; none when there is no file, which was said unless the person chose none.
   */
  async upload(media: Media, form?: { files: Added[] }): Promise<string | undefined> {
    try {
      const accept = media.extensions?.map((each) => `.${each}`)
      const [file] = await inputFiles(accept ? { accept } : {})
      if (!file) return undefined
      const added = form?.files ?? []
      const taken = [...this.content.paths(), ...added.map(({ path }) => path)]
      const path = newMediaPath(file, media, taken)
      if (typeof path !== 'string') {
        const size = formatBytes(media.maxBytes ?? 0, currentLang())
        const extension = file.name.split('.').pop()!
        notify(
          path.refused === 'type' ? t('refusedType', { extension }) : t('refusedSize', { size }),
          true,
        )
        return undefined
      }
      const content = new Uint8Array(await file.arrayBuffer())
      if (form) form.files = [...form.files, { path, content }]
      else await this.save([{ path, content }], `Add ${path}`)
      return mediaAddress(path, media)
    } catch (error) {
      sayFailure(error)
      return undefined
    }
  }

  onGithub(path: string): string {
    const { repository, branch } = this.store
    return `https://github.com/${repository}/blob/${[branch, path].map(encodeURI).join('/').replace(/[?#]/g, encodeURIComponent)}`
  }
}

let opened: Site | undefined

/** the site that is open already for a place */
export function siteAt({ repository, branch }: Place): Site | undefined {
  if (!opened || opened.token !== githubToken()) return undefined
  const { place, asked } = opened
  const names = [place.repository, asked].map((name) => name.toLowerCase())
  const same = names.includes(repository.toLowerCase())
  return same && (!branch || branch === place.branch) ? opened : undefined
}

/** whether a token is kept: here, or by the desktop app's main process, which never shows it */
export async function hasToken(): Promise<boolean> {
  const desktop = electron()
  if (!desktop) return !!githubToken()
  return ((await desktop.invoke('publish_github_status')) as { token: boolean }).token
}

/** a website without `.pages.yml`: what was found, and what makes it one that can be opened */
export interface Unset {
  proposal: Proposal
  use: (chosen: { name: string; label: string }[]) => Promise<Site | undefined>
}

export async function openSite(
  { repository, branch }: Place,
  given?: string,
  remember = false,
): Promise<Site | Unset> {
  const desktop = electron()
  const token = given ?? githubToken()
  let store: Awaited<ReturnType<typeof contentOf>>
  if (desktop)
    store = await contentOf(
      await desktopStore((...call) => desktop.invoke(...call), {
        repository,
        branch,
        token: given,
      }),
    )
  else {
    if (!token) throw new PublishError('token')
    const fetch = (input: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(input, init)
    store = await openContent({ repository, branch, token, fetch })
    if (given) keepGithubToken(given, remember)
  }
  const site = async () => {
    const config = await store.config()
    if (!config) return undefined
    return (opened = new Site(store, config, desktop ? undefined : githubToken(), repository))
  }
  const found = await site()
  if (found) return found
  const { configText, findContent } = await import('@gladoffice/site-content/detect')
  const proposal = await findContent(store)
  return {
    proposal,
    async use(chosen) {
      try {
        const content = configText(proposal, chosen)
        await store.save([{ path: CONFIG_FILE, content }], `Add ${CONFIG_FILE}`)
      } catch (error) {
        // another person made one meanwhile: that one counts
        if (!(error instanceof ContentConflict)) throw error
      }
      return site()
    },
  }
}

/** says what went wrong with a change; a conflict here is a file that another person changed */
export function sayFailure(error: unknown): void {
  const text =
    error instanceof ContentConflict ? t('failed', { error: error.message }) : failureText(error)
  const token = error instanceof PublishError && /^(?:token|permission)$/.test(error.reason)
  if (token && opened) opened.refused = text
  else if (text) notify(text, true)
}
