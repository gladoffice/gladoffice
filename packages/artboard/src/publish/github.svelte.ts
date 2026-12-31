// SPDX-License-Identifier: Apache-2.0
// The user's GitHub repository as a target of the Publish dialog, from which Cloudflare publishes
// the website (docs/spec/publish-site.md, 7).
import {
  isBranchName,
  isFolderPath,
  isRepository,
  repositoryIn,
  type GithubSite,
} from '@gladoffice/platform/github-place'
import type { GithubHost, PublishFailure, PublishStatus } from '@gladoffice/platform/publish-site'
import { t } from '../i18n'
import GithubDone from './GithubDone.svelte'
import GithubFields from './GithubFields.svelte'
import type { Outcome, PublishTarget, Sent } from './target'

export const permissionsNote = (actions: boolean) =>
  actions
    ? t(
        'Give it only this repository, with the permissions Contents and Workflows, Read and write.',
      )
    : t('Give it only this repository, with the permission Contents, Read and write.')

export class GithubTarget implements PublishTarget {
  readonly id = 'github'
  readonly label = 'GitHub'
  readonly Fields = GithubFields
  readonly Done = GithubDone

  repository = $state('')
  branch = $state('')
  folder = $state('')
  astro = $state(false)
  actions = $state(false)
  /** the options are shown: they hold something, or a failure asks for one of them */
  open = $state(false)

  token = $state('')
  remember = $state(false)
  status = $state.raw<PublishStatus>()
  private refused = $state(false)
  readonly asksToken = $derived(!!this.status && (!this.status.token || this.refused))
  readonly ready = $derived(
    !!this.status && !!this.repository.trim() && (!this.asksToken || !!this.token.trim()),
  )
  readonly kept = $derived(!!this.status?.token)
  readonly form = $derived(this.astro ? 'astro' : 'folder')

  /** the Worker's name for the steps at Cloudflare, once published */
  worker = $state<string>()

  constructor(
    private site: GithubSite | undefined,
    private readonly document: string,
    private readonly host: GithubHost,
    /** the page keeps the token itself, so the person says whether it stays */
    readonly inPage: boolean,
  ) {
    // a plain copy: the document's own object cannot cross to the main process
    if (site) this.show((this.site = { ...site }))
    this.open = !!(this.folder || this.astro || this.actions)
    void this.readStatus()
  }

  private show(site: GithubSite) {
    this.repository = site.repository
    this.branch = site.branch ?? ''
    this.folder = site.folder ?? ''
    this.astro = !!site.astro
    this.actions = !!site.actions
  }

  private readStatus(): Promise<void> {
    return this.host.status().then(
      (status) => void (this.status = status),
      () => void (this.status = { token: false, session: false }),
    )
  }

  private asked(): GithubSite {
    const branch = this.branch.trim()
    const folder = this.folder.trim().replace(/^\/+|\/+$/g, '')
    return {
      repository: repositoryIn(this.repository),
      ...(branch ? { branch } : {}),
      ...(folder ? { folder } : {}),
      ...(this.astro ? { astro: true } : {}),
      ...(this.actions ? { actions: true } : {}),
    }
  }

  problem() {
    const { repository, branch, folder } = this.asked()
    if (!isRepository(repository)) return this.said({ failed: 'name' })
    if (branch !== undefined && !isBranchName(branch)) return this.said({ failed: 'branch' })
    if (folder !== undefined && !isFolderPath(folder)) return this.said({ failed: 'folder' })
    return null
  }

  private said({ failed, detail = '' }: PublishFailure): string | null {
    if (['branch', 'folder', 'content', 'taken'].includes(failed)) this.open = true
    switch (failed) {
      case 'cancelled':
        return null
      case 'name':
        return t('Write the repository as owner/name.')
      case 'branch':
        return t('The repository has no such branch. Leave the field empty for its default branch.')
      case 'folder':
        return t('Use letters, digits, dots, hyphens and slashes for the folder.')
      case 'token':
        return t('GitHub did not accept the token.')
      case 'permission':
        return `${t('The token lacks a permission.')} ${permissionsNote(this.actions)}`
      case 'repository':
        return t('GitHub does not show this repository to the token. Check its name and the token.')
      case 'protected':
        return t('The branch is protected. Choose another branch.')
      case 'content':
        return t(
          'The repository has files that are not from this website ({file}), and nothing was changed. Choose another repository or a new folder in it.',
          { file: detail },
        )
      case 'taken':
        return t(
          'The website of another document is here. Choose another repository or a new folder in it.',
        )
      case 'too-large':
        return t('GitHub takes files of up to 100 MB: {file}', { file: detail })
      case 'too-many':
        return t('The repository has too many files.')
      case 'busy':
        return t('GitHub is busy or asks for a pause. Try again later.')
      case 'offline':
        return t('GitHub could not be reached. Check your connection.')
      default:
        return t('Publishing failed: {error}', { error: detail || failed })
    }
  }

  async publish(zip: Uint8Array<ArrayBuffer>, onSent: (sent: Sent) => void): Promise<Outcome> {
    const answer = await this.host.publish(
      zip,
      {
        site: this.asked(),
        document: this.document,
        published: this.site,
        token: this.asksToken ? this.token.trim() : undefined,
        remember: this.remember,
      },
      onSent,
    )
    if ('failed' in answer) {
      this.refused = ['token', 'permission', 'repository'].includes(answer.failed)
      return { failure: this.said(answer) }
    }
    this.site = answer.site
    this.show(answer.site)
    this.worker = answer.worker
    this.token = ''
    this.refused = false
    await this.readStatus()
    return {
      said: answer.commit
        ? t('The website is in your GitHub repository.')
        : t('The repository already has this version of the website.'),
      address: answer.address,
      record: { github: answer.site },
    }
  }

  cancel() {
    this.host.cancel()
  }

  async forget() {
    try {
      await this.host.forget()
    } finally {
      await this.readStatus()
    }
  }
}
