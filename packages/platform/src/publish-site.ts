// SPDX-License-Identifier: Apache-2.0
// Publishing a website from the desktop app (docs/spec/publish-site.md): what the dialog and the
// main process (apps/desktop/electron/publish.ts) say to each other. The token goes one way only.
import { electron } from './desktop-window'
import type { GithubSite } from './github-place'
import type { SitePlace } from './site-place'

export type PublishReason =
  | 'name'
  | 'branch'
  | 'folder'
  | 'empty'
  | 'too-many'
  | 'too-large'
  | 'token'
  | 'permission'
  | 'accounts'
  | 'no-address'
  | 'taken'
  | 'repository'
  | 'content'
  | 'protected'
  | 'busy'
  | 'offline'
  | 'refused'
  | 'cancelled'
  // of a sign-in (docs/spec/publish-sign-in.md)
  | 'signed-out'
  | 'denied'
  | 'expired'
  | 'port'

export interface PublishResult extends SitePlace {
  address: string
  /** files of the site, and those that were sent */
  files: number
  uploaded: number
}

export interface PublishFailure {
  failed: PublishReason
  /** the file, or the service's own words */
  detail?: string
  /** the Worker is this document's from now on, though the publish did not end */
  placed?: SitePlace
}

export interface PublishStatus {
  token: boolean
  /** the token is not in a keychain: it ends with the app */
  session: boolean
  /** a person can sign in here in place of a token */
  signIn?: true
  /** it is a sign-in: who, or '' when the service names nobody or several */
  as?: string
}

/** a site is published from the desktop app only: Cloudflare's API answers no web page */
export const canPublishSite = (): boolean => !!electron()

export const publishStatus = () => electron()!.invoke('publish_status') as Promise<PublishStatus>

export const publishSite = (
  zip: Uint8Array,
  site: {
    name: string
    token?: string | undefined
    published?: SitePlace | undefined
    /** the account chosen, when the sign-in reaches several */
    account?: string | undefined
  },
) => electron()!.invoke('publish_site', { ...site }, zip) as Promise<PublishResult | PublishFailure>

export const cancelPublish = () => electron()!.invoke('publish_cancel')

export const forgetPublishToken = () => electron()!.invoke('publish_forget_token')

export const onPublishProgress = (hear: (sent: { done: number; total: number }) => void) =>
  electron()!.on('publish-progress', (sent) => hear(sent as { done: number; total: number }))

export interface GithubRequest {
  site: GithubSite
  /** the document's id: its own site it may replace */
  document: string
  /** without it the kept one */
  token?: string | undefined
  /** keep the token in this browser; the desktop app always keeps it in the keychain */
  remember?: boolean
}

export interface GithubPublished {
  /** the place as the document keeps it, with the repository's own name and branch */
  site: GithubSite
  /** the repository's page */
  address: string
  /** none when nothing had changed */
  commit?: string
  /** the Worker's name in wrangler.jsonc; none when that file is the user's own */
  worker?: string
  files: number
  uploaded: number
  /** articles changed or removed in the repository, which stay as they are there */
  kept?: number
}

/** who sends to GitHub: the desktop app's main process, or in the web app the page itself */
export interface GithubHost {
  status(): Promise<PublishStatus>
  publish(
    zip: Uint8Array<ArrayBuffer>,
    request: GithubRequest,
    onSent: (sent: { done: number; total: number }) => void,
  ): Promise<GithubPublished | PublishFailure>
  cancel(): void
  forget(): Promise<void>
}

export const githubFromTheDesktop: GithubHost = {
  status: () => electron()!.invoke('publish_github_status') as Promise<PublishStatus>,
  async publish(zip, { remember: _, ...request }, onSent) {
    const stop = onPublishProgress(onSent)
    try {
      return (await electron()!.invoke('publish_github', { ...request }, zip)) as
        GithubPublished | PublishFailure
    } finally {
      stop()
    }
  },
  cancel: () => void cancelPublish(),
  forget: async () => void (await electron()!.invoke('publish_github_forget_token')),
}
