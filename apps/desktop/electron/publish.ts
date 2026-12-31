// SPDX-License-Identifier: Apache-2.0
// Publishing a website to the user's own Cloudflare account or GitHub repository
// (docs/spec/publish-site.md, 3 and 7): the page hands over the exported folder; the person agrees
// in the app's own dialog, each time; the token stays in the main process and the system keychain.
import {
  publishToCloudflare,
  type CloudflareOptions,
} from '@gladoffice/cloud-storage/cloudflare-site'
import { publishToGithub } from '@gladoffice/cloud-storage/github-site'
import { PublishError, siteFiles } from '@gladoffice/cloud-storage/site'
import { isRepository, type GithubSite } from '@gladoffice/platform/github-place'
import type {
  GithubPublished,
  PublishFailure,
  PublishResult,
  PublishStatus,
} from '@gladoffice/platform/publish-site'
import { isSiteName, type SitePlace } from '@gladoffice/platform/site-place'
import type { Confirmation } from './addon'
import { words } from './words'

/** the keychain's entries (native/core/src/keychain.rs, ENTRIES) */
type Entry = 'cloudflare-token' | 'github-token'

interface PublisherOptions {
  addon: {
    keychain_get(name: string): Promise<string | null>
    keychain_set(name: string, secret: string): Promise<void>
    keychain_delete(name: string): Promise<void>
  }
  fetch: typeof fetch
  noNetwork: () => boolean
  confirm: (text: Confirmation) => Promise<boolean>
  progress: (sent: { done: number; total: number }) => void
  /** the system's language, for the dialog */
  language: () => string
  wait?: CloudflareOptions['wait']
}

/** what a run may use once the person agreed */
interface Run {
  token: string
  signal: AbortSignal
  fetch: typeof fetch
  onProgress: (sent: number, total: number) => void
}

/** what a run may use once the person agreed */
interface Run {
  token: string
  signal: AbortSignal
  fetch: typeof fetch
  onProgress: (sent: number, total: number) => void
}

export class Publisher {
  private running: AbortController | undefined
  /** the tokens of this run, when the system has no keychain to keep them */
  private readonly tokens = new Map<Entry, string>()
  /** GitHub's objects sent before: a publish that was cut off goes on where it was */
  private readonly sent = new Set<string>()

  constructor(private readonly options: PublisherOptions) {}

  /** the session's guard lets requests out only while a publish the person agreed to runs */
  requesting = false

  private async kept(entry: Entry): Promise<string | undefined> {
    const token = this.tokens.get(entry)
    return token ?? (await this.options.addon.keychain_get(entry).catch(() => null)) ?? undefined
  }

  private async keep(entry: Entry, token: string): Promise<void> {
    this.tokens.delete(entry)
    await this.options.addon
      .keychain_set(entry, token)
      .catch(() => void this.tokens.set(entry, token))
  }

  /** whether there is a token, and whether it ends with this run: never the token */
  async status(entry: Entry = 'cloudflare-token'): Promise<PublishStatus> {
    return { token: !!(await this.kept(entry)), session: this.tokens.has(entry) }
  }

  private async run<T>(
    entry: Entry,
    given: string | null,
    question: (word: ReturnType<typeof words>) => string,
    send: (run: Run) => Promise<T>,
  ): Promise<T | PublishFailure> {
    const { noNetwork, confirm, progress, language, fetch } = this.options
    if (this.running) throw new Error('Refused: a website is being published.')
    if (noNetwork()) return { failed: 'offline' }
    const running = (this.running = new AbortController())
    try {
      const token = given?.trim() || (await this.kept(entry))
      if (!token) return { failed: 'token' }
      const word = words(language())
      const agreed = await confirm({
        title: word('publishTitle'),
        message: question(word),
        allow: word('publishAllow'),
        cancel: word('cancel'),
      })
      if (!agreed) return { failed: 'cancelled' }
      if (noNetwork()) return { failed: 'offline' }
      this.requesting = true
      const done = await send({
        token,
        fetch,
        signal: running.signal,
        onProgress: (sent, total) => progress({ done: sent, total }),
      })
      if (given) await this.keep(entry, token)
      return done
    } catch (error) {
      if (!(error instanceof PublishError)) throw error
      const { reason: failed, detail, placed } = error
      return { failed, ...(detail ? { detail } : {}), ...(placed ? { placed } : {}) }
    } finally {
      this.requesting = false
      this.running = undefined
    }
  }

  async publish(
    name: string,
    given: string | null,
    published: SitePlace | null,
    zip: Uint8Array,
  ): Promise<PublishResult | PublishFailure> {
    if (!isSiteName(name)) return { failed: 'name' }
    const { wait } = this.options
    return this.run(
      'cloudflare-token',
      given,
      (word) => {
        const again = published?.name === name ? `\n\n${word('publishReplaces')}` : ''
        return `${word('publishLead')}\n\n${name}${again}`
      },
      (run) =>
        publishToCloudflare({
          ...run,
          ...(wait ? { wait } : {}),
          files: siteFiles(zip),
          name,
          published: published ?? undefined,
        }),
    )
  }

  async publishGithub(
    site: GithubSite,
    document: string,
    given: string | null,
    published: GithubSite | null,
    zip: Uint8Array,
  ): Promise<GithubPublished | PublishFailure> {
    // the question shows it: nothing but a repository's name may stand there
    if (!isRepository(site.repository)) return { failed: 'name' }
    return this.run(
      'github-token',
      given,
      (word) => `${word('publishGithubLead')}\n\n${site.repository}`,
      (run) =>
        publishToGithub({
          ...run,
          files: siteFiles(zip),
          site,
          document,
          published: published ?? undefined,
          sent: this.sent,
        }),
    )
  }

  cancel(): void {
    this.running?.abort()
  }

  async forget(entry: Entry = 'cloudflare-token'): Promise<void> {
    this.tokens.delete(entry)
    await this.options.addon.keychain_delete(entry)
  }

  async forgetAll(): Promise<void> {
    await Promise.allSettled([this.forget('cloudflare-token'), this.forget('github-token')])
  }

  commands() {
    return {
      publish_status: () => this.status(),
      publish_site: this.publish.bind(this),
      publish_forget_token: () => this.forget(),
      publish_github_status: () => this.status('github-token'),
      publish_github: this.publishGithub.bind(this),
      publish_github_forget_token: () => this.forget('github-token'),
      publish_cancel: () => this.cancel(),
    }
  }
}
