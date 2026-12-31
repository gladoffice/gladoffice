// SPDX-License-Identifier: Apache-2.0
// Publishing a website to the user's own Cloudflare account (docs/spec/publish-site.md, 3): the
// page hands over the exported folder; the person agrees in the app's own dialog, each time; the
// token stays in the main process and the system keychain.
import {
  publishToCloudflare,
  type CloudflareOptions,
} from '@gladoffice/cloud-storage/cloudflare-site'
import { PublishError, siteFiles } from '@gladoffice/cloud-storage/site'
import type { PublishFailure, PublishResult } from '@gladoffice/platform/publish-site'
import { isSiteName, type SitePlace } from '@gladoffice/platform/site-place'
import type { Confirmation } from './addon'
import { words } from './words'

/** the keychain's entry (native/core/src/keychain.rs, ENTRIES) */
const ENTRY = 'cloudflare-token'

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

export class Publisher {
  private running: AbortController | undefined
  /** the token of this run, when the system has no keychain to keep it */
  private token: string | undefined

  constructor(private readonly options: PublisherOptions) {}

  /** the session's guard lets requests out only while a publish the person agreed to runs */
  requesting = false

  private async kept(): Promise<string | undefined> {
    if (this.token) return this.token
    return (await this.options.addon.keychain_get(ENTRY).catch(() => null)) ?? undefined
  }

  private async keep(token: string): Promise<void> {
    this.token = undefined
    await this.options.addon.keychain_set(ENTRY, token).catch(() => (this.token = token))
  }

  /** whether there is a token, and whether it ends with this run: never the token */
  async status(): Promise<{ token: boolean; session: boolean }> {
    return { token: !!(await this.kept()), session: !!this.token }
  }

  async publish(
    name: string,
    given: string | null,
    published: SitePlace | null,
    zip: Uint8Array,
  ): Promise<PublishResult | PublishFailure> {
    const { addon: _, noNetwork, confirm, progress, language, ...network } = this.options
    if (this.running) throw new Error('Refused: a website is being published.')
    if (!isSiteName(name)) return { failed: 'name' }
    if (noNetwork()) return { failed: 'offline' }
    const running = (this.running = new AbortController())
    try {
      const token = given?.trim() || (await this.kept())
      if (!token) return { failed: 'token' }
      const word = words(language())
      const again = published?.name === name ? `\n\n${word('publishReplaces')}` : ''
      const agreed = await confirm({
        title: word('publishTitle'),
        message: `${word('publishLead')}\n\n${name}${again}`,
        allow: word('publishAllow'),
        cancel: word('cancel'),
      })
      if (!agreed) return { failed: 'cancelled' }
      if (noNetwork()) return { failed: 'offline' }
      this.requesting = true
      const done = await publishToCloudflare({
        ...network,
        files: siteFiles(zip),
        name,
        token,
        published: published ?? undefined,
        signal: running.signal,
        onProgress: (sent, total) => progress({ done: sent, total }),
      })
      if (given) await this.keep(token)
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

  cancel(): void {
    this.running?.abort()
  }

  async forget(): Promise<void> {
    this.token = undefined
    await this.options.addon.keychain_delete(ENTRY)
  }

  commands() {
    return {
      publish_status: () => this.status(),
      publish_site: this.publish.bind(this),
      publish_cancel: () => this.cancel(),
      publish_forget_token: () => this.forget(),
    }
  }
}
