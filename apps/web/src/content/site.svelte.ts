// SPDX-License-Identifier: Apache-2.0
// The opened website (docs/spec/site-content.md, 1 and 7). It stays open while the app runs: the page
// in Home's place goes away with each change of tab.
import { repositoriesOf } from '@gladoffice/cloud-storage/github-repo'
import { PublishError } from '@gladoffice/cloud-storage/site'
import { IndexedDbStorage } from '@gladoffice/platform'
import { electron } from '@gladoffice/platform/desktop-window'
import { repositoryIn } from '@gladoffice/platform/github-place'
import { githubToken, keepGithubToken } from '@gladoffice/platform/github-token'
import { githubFromTheDesktop, type PublishStatus } from '@gladoffice/platform/publish-site'
import { signInText } from '@gladoffice/ui/svelte/sign-in-strings'
import {
  CONFIG_FILE,
  contentsOf,
  type Collection,
  type Media,
  type SingleFile,
  type SiteConfig,
} from '@gladoffice/site-content/config'
import { rememberSite } from '@gladoffice/platform/known-sites'
import { desktopRepositories, desktopStore } from '@gladoffice/site-content/desktop'
import type { Proposal } from '@gladoffice/site-content/detect'
import { draftsOf, type Draft } from '@gladoffice/site-content/drafts'
import { DataError } from '@gladoffice/site-content/entry'
import { inputFiles } from '@gladoffice/platform/browser'
import { mediaAddress, newMediaPath } from '@gladoffice/site-content/files'
import { websiteOf, type Website } from '@gladoffice/site-content/places'
import { pictureReader, type Added } from '@gladoffice/site-content/preview'
import { ContentConflict, contentOf, openContent } from '@gladoffice/site-content/repository'
import type { Change } from '@gladoffice/site-content/store'
import { SvelteSet } from 'svelte/reactivity'
import { formatBytes } from '../file-kind'
import { currentLang } from '../i18n/runtime.svelte'
import { notify } from '../lib/notices.svelte'
import type { Adding } from './add-files.svelte'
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
  /** which draft a new one is: several may wait on this device */
  draft?: string | undefined
  /** files become articles */
  add?: string | undefined
}

const NAMES = ['repository', 'branch', 'at', 'entry', 'from', 'draft', 'add'] as const

/** what becomes an article, and the pictures of Markdown files (docs/spec/site-content.md, 12) */
export const ARTICLE_FILES = [
  '.docx,.docm,.dotx,.dotm,.gladdoc,.doc,.odt,.rtf,.html,.htm,.md,.markdown',
  'image/*',
]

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
  if (signedIn && /^(?:permission|repository)$/.test(reason))
    return signInText(currentLang(), 'repositoryRefused')
  switch (reason) {
    case 'cancelled':
      return undefined
    case 'name':
      return t('failedName')
    case 'branch':
      return t('failedBranch')
    case 'token':
      return t('failedToken')
    case 'signed-out':
      return signInText(currentLang(), 'signedOut')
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

export interface Failure {
  text: string
  /** another token may help */
  token?: boolean
}
export const isTokenFailure = (error: unknown): error is PublishError =>
  error instanceof PublishError && /^(?:token|permission|signed-out)$/.test(error.reason)

/** what the drafts that were set aside in a conflict are called, before their time; no path has a line end */
export const asideOf = (entry: string) => `aside\n${entry}\n`

/** what the name of a draft says: its file, or `new:` with a collection and what the address needs */
export function draftPlace({ entry }: Draft) {
  const [first = '', second = '', draft = ''] = entry.split('\n')
  if (!first.startsWith('new:')) return { path: first === 'aside' ? second : first, more: {} }
  return { path: '', kind: first, more: { from: second || undefined, draft } }
}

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
  refused = $state.raw<{ said: string | undefined; signedOut: boolean }>()
  /** the entries with a draft on this device */
  readonly drafted = new SvelteSet<string>()
  readonly drafts
  readonly contents: (Collection | SingleFile)[]
  readonly picture
  /** the entry that was open writes its draft; the next one waits for it */
  leaving: Promise<void> = Promise.resolve()
  /** the last save of each entry: one that opens waits for its own */
  readonly saves = new Map<string, Promise<string | undefined>>()
  /** its path, where the list goes back to */
  left: string | undefined
  /** the list that was shown last, and what of it */
  list:
    | {
        name: string
        query: string
        only: 'all' | 'live' | 'draft' | 'changed'
        by: string | undefined
        descending: boolean
      }
    | undefined
  /** the token reads no builds: nobody asks for them again in this visit */
  blind = false
  /** the files that become articles, until they are saved */
  adding: Adding | undefined
  /** those that were picked or dropped in the list, on their way there */
  chosen: File[] = []

  constructor(
    private readonly store: Awaited<ReturnType<typeof contentOf>>,
    readonly config: SiteConfig,
    readonly website: Website,
    readonly token: string | undefined,
    /**
     * what it was opened by: GitHub answers a renamed repository's old name too, and has a branch of
     * its own choice for none
     */
    readonly asked: Place,
  ) {
    this.drafts = draftsOf(
      new IndexedDbStorage('gladoffice-content-v1'),
      // no name is a number alone: it has an owner
      String(store.number ?? store.repository),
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

  /** what the draft of a new entry is called: one that no other tab has, or a name never used before */
  async newDraft(
    collection: string,
    from: string | undefined,
    all: Draft[],
    /** the one the address names */
    asked?: string,
  ): Promise<string> {
    const { repository, branch } = this.place
    const name = `new:${collection}\n${from ?? ''}`
    const left = all.map(({ entry }) => entry).filter((each) => `${each}\n`.startsWith(`${name}\n`))
    const own = `${name}\n${crypto.randomUUID()}`
    const wanted = asked === undefined ? left : [asked ? `${name}\n${asked}` : name]
    for (const each of [...wanted, own])
      if (await hold(`gladoffice-content\n${repository}\n${branch}\n${each}`)) return each
    return own
  }

  forget(draft: string): void {
    this.drafted.delete(draft)
    void this.drafts.remove(draft).catch(() => {})
  }
  /** a newer one that another tab wrote stays */
  forgetOwn(draft: string): void {
    this.drafted.delete(draft)
    void this.drafts.removeOwn(draft).then(
      (gone) => gone || this.drafted.add(draft),
      () => {},
    )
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
    for (const key of keys) this.forgetOwn(key)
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

  /** the name of the commit; none when there was nothing to save */
  async save(changes: Change[], message: string): Promise<string | undefined> {
    try {
      return await this.store.save(changes, message)
    } finally {
      this.seen++
    }
  }

  private reading = 0
  private readonly waiting: (() => void)[] = []
  /** A picture of a list: four are read at a time, and none that was scrolled away meanwhile. */
  async thumbnail(address: string, wanted: () => boolean): Promise<string> {
    // one that waited takes over the place of the one that ends
    if (this.reading >= 4) await new Promise<void>((resolve) => this.waiting.push(resolve))
    else this.reading++
    try {
      return wanted() ? await this.picture(address) : ''
    } finally {
      const next = this.waiting.shift()
      if (next) next()
      else this.reading--
    }
  }

  /**
   * A file, or one the person picks, goes into a library: with the next save of `form`, or at once.
   * Its address; none when there is no file, which was said unless the person chose none.
   */
  async upload(media: Media, form?: { files: Added[] }, given?: File): Promise<string | undefined> {
    try {
      const accept = media.extensions?.map((each) => `.${each}`)
      const [file] = given ? [given] : await inputFiles(accept ? { accept } : {})
      if (!file) return undefined
      const added = form?.files ?? []
      const taken = [...this.content.paths(), ...added.map(({ path }) => path)]
      const path = newMediaPath(file, media, taken)
      if (typeof path !== 'string') {
        const size = formatBytes(media.maxBytes ?? 0, currentLang())
        const extension = file.name.split('.').pop()!
        notify(
          path.refused === 'type' ? t('refusedType', { extension }) : t('refusedSize', { size }),
          { input: true },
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
  const names = [place, asked].map((each) => each.repository.toLowerCase())
  const same = names.includes(repository.toLowerCase())
  return same && [place.branch, asked.branch].includes(branch) ? opened : undefined
}

/** what is kept for GitHub: here, or by the desktop app's main process, which never shows it */
export async function githubStatus(): Promise<PublishStatus> {
  const status = electron()
    ? await githubFromTheDesktop.status()
    : { token: !!githubToken(), session: false }
  signedIn = status.as !== undefined
  return status
}
/** for the words of a failure */
let signedIn = false

export const hasToken = async (): Promise<boolean> => (await githubStatus()).token

/** what a request in the page goes with: a new token, else the one that is kept */
function connection(given?: string) {
  const token = given ?? githubToken()
  if (!token) throw new PublishError('token')
  const fetch = (input: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(input, init)
  return { token, fetch }
}

/** The repositories a token opens, by `owner/name`. A new one that GitHub takes is kept. */
export async function repositories(given?: string, remember = false): Promise<string[]> {
  const desktop = electron()
  if (desktop) return desktopRepositories((...call) => desktop.invoke(...call), given)
  const found = await repositoriesOf(connection(given))
  if (given) keepGithubToken(given, remember)
  return found
}

/** a website without `.pages.yml`: what was found, and what makes it one that can be opened */
export interface Unset {
  proposal: Proposal
  use: (chosen: { name: string; label: string }[]) => Promise<Site | undefined>
}

export async function openSite({ repository, branch }: Place): Promise<Site | Unset> {
  const desktop = electron()
  const store = desktop
    ? await contentOf(
        await desktopStore((...call) => desktop.invoke(...call), { repository, branch }),
      )
    : await openContent({ repository, branch, ...connection() })
  const site = async () => {
    const config = await store.config()
    if (!config) return undefined
    const website = await websiteOf(store, contentsOf(config.items))
    const token = desktop ? undefined : githubToken()
    opened = new Site(store, config, website, token, { repository, branch })
    rememberSite({ ...opened.place, name: website.name, address: website.address })
    return opened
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

/** for `notify`: what a person can mend or wait for offers no report on GitHub */
export const blame = (error: unknown) => ({
  input:
    error instanceof ContentConflict ||
    error instanceof DataError ||
    (error instanceof PublishError && error.reason !== 'refused'),
})

/** says what went wrong with a change; a conflict here is a file that another person changed */
export function sayFailure(error: unknown, title?: string): void {
  const text =
    error instanceof ContentConflict
      ? t(error.sha ? 'othersChanged' : 'othersDeleted', {
          title: title ?? error.path.split('/').pop()!,
        })
      : failureText(error)
  if (isTokenFailure(error) && opened)
    opened.refused = { said: text, signedOut: error.reason === 'signed-out' }
  else if (text) notify(text, blame(error))
}
