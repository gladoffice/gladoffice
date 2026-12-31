// SPDX-License-Identifier: Apache-2.0
// Publishing a website from the desktop app (docs/spec/publish-site.md): what the dialog and the
// main process (apps/desktop/electron/publish.ts) say to each other. The token goes one way only.
import { electron } from './desktop-window'
import type { SitePlace } from './site-place'

export type PublishReason =
  | 'name'
  | 'empty'
  | 'too-many'
  | 'too-large'
  | 'token'
  | 'permission'
  | 'accounts'
  | 'no-address'
  | 'taken'
  | 'busy'
  | 'offline'
  | 'refused'
  | 'cancelled'

export interface PublishResult extends SitePlace {
  address: string
  /** files of the site, and those that were sent */
  files: number
  uploaded: number
}

export interface PublishFailure {
  failed: PublishReason
  /** the file, or Cloudflare's own words */
  detail?: string
  /** the Worker is this document's from now on, though the publish did not end */
  placed?: SitePlace
}

export interface PublishStatus {
  token: boolean
  /** the token is not in a keychain: it ends with the app */
  session: boolean
}

/** a site is published from the desktop app only: Cloudflare's API answers no web page */
export const canPublishSite = (): boolean => !!electron()

export const publishStatus = () => electron()!.invoke('publish_status') as Promise<PublishStatus>

export const publishSite = (
  zip: Uint8Array,
  site: { name: string; token?: string | undefined; published?: SitePlace | undefined },
) => electron()!.invoke('publish_site', { ...site }, zip) as Promise<PublishResult | PublishFailure>

export const cancelPublish = () => electron()!.invoke('publish_cancel')

export const forgetPublishToken = () => electron()!.invoke('publish_forget_token')

export const onPublishProgress = (hear: (sent: { done: number; total: number }) => void) =>
  electron()!.on('publish-progress', (sent) => hear(sent as { done: number; total: number }))
