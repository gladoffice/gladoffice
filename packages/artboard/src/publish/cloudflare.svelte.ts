// SPDX-License-Identifier: Apache-2.0
// Cloudflare as a target of the Publish dialog, in the desktop app only: its main process holds
// the token, asks the person and sends (docs/spec/publish-site.md, 3).
import {
  cancelPublish,
  forgetPublishToken,
  onPublishProgress,
  publishSite,
  publishStatus,
  type PublishFailure,
  type PublishStatus,
} from '@gladoffice/platform/publish-site'
import { isSiteName, type CloudflareSite } from '@gladoffice/platform/site-place'
import { t } from '../i18n'
import CloudflareFields from './CloudflareFields.svelte'
import type { Outcome, PublishTarget, Sent } from './target'

export const permissionsNote = () =>
  t('It needs these permissions: Workers Scripts, Edit, and Account Settings, Read.')

function said({ failed, detail }: PublishFailure): string | null {
  switch (failed) {
    case 'cancelled':
      return null
    case 'name':
      return t('Use small letters, digits and hyphens for the name, with no hyphen at the ends.')
    case 'token':
      return t('Cloudflare did not accept the token.')
    case 'permission':
      return `${t('The token lacks a permission.')} ${permissionsNote()}`
    case 'accounts':
      return t('The token reaches several accounts. Create one for a single account.')
    case 'no-address':
      return t(
        'Your Cloudflare account has no workers.dev address yet. Open Workers & Pages in its dashboard once, then try again.',
      )
    case 'taken':
      return t(
        'Your account already has a Worker with this name, and this document did not publish it. Choose another name.',
      )
    case 'too-large':
      return t('Cloudflare takes files of up to 25 MB: {file}', { file: detail ?? '' })
    case 'too-many':
      return t('The website has more than 20,000 files.')
    case 'busy':
      return t('Cloudflare is busy. Try again later.')
    case 'offline':
      return t('Cloudflare could not be reached. Check your connection.')
    default:
      return t('Publishing failed: {error}', { error: detail ?? failed })
  }
}

export class CloudflareTarget implements PublishTarget {
  readonly id = 'cloudflare'
  readonly label = 'Cloudflare'
  readonly Fields = CloudflareFields

  name = $state('')
  token = $state('')
  status = $state.raw<PublishStatus>()
  /** the kept token did not do: another is asked for */
  private refused = $state(false)
  readonly asksToken = $derived(!!this.status && (!this.status.token || this.refused))
  readonly ready = $derived(!!this.status && (!this.asksToken || !!this.token.trim()))
  readonly kept = $derived(!!this.status?.token)

  constructor(
    private site: CloudflareSite | undefined,
    name: string,
  ) {
    this.name = site?.name ?? (name || 'my-site')
    void this.readStatus()
  }

  private readStatus(): Promise<void> {
    return publishStatus().then(
      (status) => void (this.status = status),
      () => void (this.status = { token: false, session: false }),
    )
  }

  problem() {
    return isSiteName(this.name) ? null : said({ failed: 'name' })
  }

  async publish(zip: Uint8Array<ArrayBuffer>, onSent: (sent: Sent) => void): Promise<Outcome> {
    const { site, name } = this
    const stop = onPublishProgress(onSent)
    try {
      const answer = await publishSite(zip, {
        name,
        token: this.asksToken ? this.token.trim() : undefined,
        published: site && { account: site.account, name: site.name },
      })
      if ('failed' in answer) {
        // until another token has published: one just typed is kept only then
        this.refused ||= ['token', 'permission', 'accounts'].includes(answer.failed)
        const { placed } = answer
        // the same place keeps the address it has
        const moved = placed && (placed.account !== site?.account || placed.name !== site.name)
        if (moved) this.site = placed
        return { failure: said(answer), ...(moved ? { record: { cloudflare: placed } } : {}) }
      }
      const { account, address } = answer
      this.site = { account, name, address }
      this.token = ''
      this.refused = false
      await this.readStatus()
      return {
        address,
        note: t('A new address can take a minute to answer.'),
        record: { cloudflare: this.site },
      }
    } finally {
      stop()
    }
  }

  cancel() {
    void cancelPublish()
  }

  async forget() {
    try {
      await forgetPublishToken()
    } finally {
      await this.readStatus()
    }
  }
}
