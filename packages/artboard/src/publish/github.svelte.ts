// SPDX-License-Identifier: Apache-2.0
// The user's GitHub repository as a target of the Publish dialog, from which Cloudflare publishes
// the website (docs/spec/publish-site.md, 7).
import {
  buildCommand,
  frameworkOf,
  isBranchName,
  isFolderPath,
  isRepository,
  repositoryIn,
  type GithubSite,
} from '@gladoffice/platform/github-place'
import { rememberSite } from '@gladoffice/platform/known-sites'
import type { GithubHost, PublishFailure } from '@gladoffice/platform/publish-site'
import { siteWorkerName } from '@gladoffice/platform/site-worker'
import { signInText } from '@gladoffice/ui/svelte/sign-in-strings'
import { locale } from '../i18n'
import { t } from './strings'
import GithubDone from './GithubDone.svelte'
import GithubFields from './GithubFields.svelte'
import type { Outcome, PublishTarget, Sent } from './target'
import { TokenTarget } from './token.svelte'

const permissionsNote = (actions: boolean) =>
  actions
    ? t(
        'Give it only this repository, with the permissions Contents and Workflows, Read and write.',
      )
    : t('Give it only this repository, with the permission Contents, Read and write.')

export class GithubTarget extends TokenTarget implements PublishTarget {
  readonly id = 'github'
  readonly label = 'GitHub'
  readonly Fields = GithubFields
  readonly Done = GithubDone

  override readonly sessionNote: boolean

  repository = $state('')
  branch = $state('')
  folder = $state('')
  form = $state<PublishTarget['form']>('folder')
  actions = $state(false)
  /** the options are shown: they hold something, or a failure asks for one of them */
  open = $state(false)

  remember = $state(false)
  readonly ready = $derived(this.hasToken && !!this.repository.trim())

  /** the repository has our workflow: taking it away needs Workflows too */
  private workflow = false

  /** the Worker's name for the steps at Cloudflare, once published */
  worker = $state<string>()
  readonly build = $derived(buildCommand(this.asked()))
  /** articles changed in the repository, which this publish left alone */
  keptArticles = $state(0)

  /** where the articles of the published website are edited (docs/spec/site-content.md, 1) */
  articles = $state<string>()

  constructor(
    site: GithubSite | undefined,
    private readonly document: string,
    private readonly host: GithubHost,
    /** the page keeps the token itself, so the person says whether it stays */
    readonly inPage: boolean,
    /** what a new repository is called */
    readonly name = 'my-site',
  ) {
    super(host)
    this.sessionNote = !inPage
    if (site) this.show(site)
    this.open = !!(this.folder || this.form !== 'folder' || this.actions)
  }

  private show(site: GithubSite) {
    this.repository = site.repository
    this.branch = site.branch ?? ''
    this.folder = site.folder ?? ''
    const framework = frameworkOf(site)
    this.form = framework ?? 'folder'
    this.workflow = this.actions = !!site.actions
    const { repository, branch } = site
    const query = new URLSearchParams({ repository, ...(branch ? { branch } : {}) })
    // the window's own address: only its hash changes, and the document stays open
    this.articles = framework
      ? `${parent.location.href.split('#')[0]}#/content?${query}`
      : undefined
  }

  private asked(): GithubSite {
    const branch = this.branch.trim()
    const folder = this.folder.trim().replace(/^\/+|\/+$/g, '')
    return {
      repository: repositoryIn(this.repository),
      ...(branch ? { branch } : {}),
      ...(folder ? { folder } : {}),
      ...(this.form === 'folder' ? {} : { [this.form]: true }),
      ...(this.actions ? { actions: true } : {}),
    }
  }

  /** the Worker a workflow of ours writes over, said before Publish */
  readonly project = $derived.by(() => {
    const site = this.asked()
    return this.actions && isRepository(site.repository) ? siteWorkerName(site) : undefined
  })

  problem() {
    const { repository, branch, folder } = this.asked()
    if (!isRepository(repository)) return this.said({ failed: 'name' })
    if (branch !== undefined && !isBranchName(branch)) return this.said({ failed: 'branch' })
    if (folder !== undefined && !isFolderPath(folder)) return this.said({ failed: 'folder' })
    return null
  }

  private said({ failed, detail = '' }: PublishFailure): string | null {
    if (['branch', 'folder', 'content', 'taken'].includes(failed)) this.open = true
    if (failed === 'signed-out') return signInText(locale.current, 'signedOut')
    if (this.signedIn && /^(?:permission|repository)$/.test(failed))
      return signInText(locale.current, 'repositoryRefused')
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
        return `${t('The token lacks a permission.')} ${permissionsNote(this.actions || this.workflow)}`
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
        token: this.given,
        remember: this.remember,
      },
      onSent,
    )
    if ('failed' in answer) {
      const failure = this.said(answer)
      this.refuse(answer.failed, ['token', 'permission'])
      return { failure }
    }
    this.show(answer.site)
    if (answer.site.astro) rememberSite(answer.site)
    this.worker = answer.worker
    this.keptArticles = answer.kept ?? 0
    await this.accepted()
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
}
