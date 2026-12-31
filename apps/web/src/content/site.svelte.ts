// SPDX-License-Identifier: Apache-2.0
// The opened website (docs/spec/site-content.md, 1 and 7). It stays open while the app runs: the page
// in Home's place goes away with each change of tab.
import { PublishError } from '@gladoffice/cloud-storage/site'
import { IndexedDbStorage } from '@gladoffice/platform'
import { electron } from '@gladoffice/platform/desktop-window'
import { repositoryIn } from '@gladoffice/platform/github-place'
import { githubToken, keepGithubToken } from '@gladoffice/platform/github-token'
import {
  contentsOf,
  type Collection,
  type Media,
  type SingleFile,
  type SiteConfig,
} from '@gladoffice/site-content/config'
import { desktopStore } from '@gladoffice/site-content/desktop'
import { draftsOf } from '@gladoffice/site-content/drafts'
import { DataError } from '@gladoffice/site-content/entry'
import { pictureReader } from '@gladoffice/site-content/preview'
import { ContentConflict, contentOf, openContent } from '@gladoffice/site-content/repository'
import type { Change } from '@gladoffice/site-content/store'
import { SvelteSet } from 'svelte/reactivity'
import { formatBytes } from '../file-kind'
import { currentLang } from '../i18n/runtime.svelte'
import { notify } from '../lib/notices.svelte'
import { t } from './strings'

export interface Place {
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

export class Site {
  /** counts what was read or saved: who shows it reads this */
  private seen = $state(0)
  /** the entries with a draft on this device */
  readonly drafted = new SvelteSet<string>()
  readonly drafts
  readonly contents: (Collection | SingleFile)[]
  readonly picture
  /** the entry that was open writes its draft; the next one waits for it */
  leaving: Promise<void> = Promise.resolve()

  constructor(
    private readonly store: Awaited<ReturnType<typeof contentOf>>,
    readonly config: SiteConfig,
    readonly token: string | undefined,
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

  get place(): Place {
    const { repository, branch } = this.store
    return { repository, branch }
  }

  /** the content; read inside a component it follows what is read and saved */
  get content() {
    void this.seen
    return this.store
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

  /** why a library does not take a file */
  refusal(reason: 'type' | 'size', { name }: File, { maxBytes = 0 }: Media): string {
    if (reason === 'type') return t('refusedType', { extension: name.split('.').pop()! })
    return t('refusedSize', { size: formatBytes(maxBytes, currentLang()) })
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
  const { place } = opened
  const same = place.repository.toLowerCase() === repository.toLowerCase()
  return same && (!branch || branch === place.branch) ? opened : undefined
}

/** whether a token is kept: here, or by the desktop app's main process, which never shows it */
export async function hasToken(): Promise<boolean> {
  const desktop = electron()
  if (!desktop) return !!githubToken()
  return ((await desktop.invoke('publish_github_status')) as { token: boolean }).token
}

/** none: the repository has no `.pages.yml` */
export async function openSite(
  { repository, branch }: Place,
  given?: string,
  remember = false,
): Promise<Site | undefined> {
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
  const config = await store.config()
  if (!config) return undefined
  return (opened = new Site(store, config, desktop ? undefined : githubToken()))
}

/** says what went wrong with a change; a conflict here is a file that another person changed */
export function sayFailure(error: unknown): void {
  const text =
    error instanceof ContentConflict ? t('failed', { error: error.message }) : failureText(error)
  if (text) notify(text, true)
}
