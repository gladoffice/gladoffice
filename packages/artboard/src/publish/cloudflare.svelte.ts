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
import { signInChoices, type SignInChoice } from '@gladoffice/platform/sign-in'
import { isSiteName, type CloudflareSite } from '@gladoffice/platform/site-place'
import { signInText } from '@gladoffice/ui/svelte/sign-in-strings'
import { locale } from '../i18n'
import { t } from './strings'
import CloudflareFields from './CloudflareFields.svelte'
import type { Outcome, PublishTarget, Sent } from './target'
import { TokenTarget } from './token.svelte'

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

export class CloudflareTarget extends TokenTarget implements PublishTarget {
  readonly id = 'cloudflare'
  readonly label = 'Cloudflare'
  readonly Fields = CloudflareFields
  readonly form = 'folder'

  name = $state('')
  private listed = $state.raw<{ of: PublishStatus | undefined; accounts: SignInChoice[] }>()
  /** those the sign-in of now reaches; with one or none known there is nothing to choose */
  readonly accounts = $derived(
    this.signedIn && this.listed?.of === this.status ? this.listed!.accounts : [],
  )
  account = $state('')
  private readonly chosen = $derived(this.accounts.find(({ id }) => id === this.account)?.id)
  readonly ready = $derived(this.hasToken && (this.accounts.length < 2 || !!this.chosen))

  constructor(
    private site: CloudflareSite | undefined,
    name: string,
  ) {
    super({ status: publishStatus, forget: forgetPublishToken })
    this.name = site?.name ?? (name || 'my-site')
  }

  async readAccounts() {
    const of = this.status
    const answer = await signInChoices('cloudflare').catch(() => [])
    // a publish says what is wrong
    if ('failed' in answer) return this.refuse(answer.failed, [])
    this.listed = { of, accounts: answer }
    if (!this.chosen) this.account = answer.find(({ id }) => id === this.site?.account)?.id ?? ''
  }

  problem() {
    return isSiteName(this.name) ? null : said({ failed: 'name' })
  }

  /** in the words for a sign-in, where the token's do not fit */
  private failureOf(answer: PublishFailure): string | null {
    const { failed } = answer
    const lang = locale.current
    if (failed === 'signed-out') return signInText(lang, 'signedOut')
    if (this.signedIn && failed === 'permission') return signInText(lang, 'accountRefused')
    if (this.signedIn && failed === 'accounts') return signInText(lang, 'chooseAccount')
    return said(answer)
  }

  async publish(zip: Uint8Array<ArrayBuffer>, onSent: (sent: Sent) => void): Promise<Outcome> {
    const { site, name } = this
    const stop = onPublishProgress(onSent)
    try {
      const answer = await publishSite(zip, {
        name,
        token: this.given,
        published: site && { account: site.account, name: site.name },
        ...(this.chosen ? { account: this.chosen } : {}),
      })
      if ('failed' in answer) {
        const failure = this.failureOf(answer)
        this.refuse(answer.failed, ['token', 'permission', 'accounts'])
        // they could not be listed before, and one is to be chosen
        if (this.signedIn && answer.failed === 'accounts') void this.readAccounts()
        const { placed } = answer
        // the same place keeps the address it has
        const moved = placed && (placed.account !== site?.account || placed.name !== site.name)
        if (moved) this.site = placed
        return { failure, ...(moved ? { record: { cloudflare: placed } } : {}) }
      }
      const { account, address } = answer
      this.site = { account, name, address }
      await this.accepted()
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
}
