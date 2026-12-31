// SPDX-License-Identifier: Apache-2.0
// Publishing a website to the user's own Cloudflare account or GitHub repository
// (docs/spec/publish-site.md, 3 and 7): the page hands over the exported folder; the person agrees
// in the app's own dialog, each time; the token stays in the main process and the system keychain.
import { publishToCloudflare } from '@gladoffice/cloud-storage/cloudflare-site'
import { publishToGithub } from '@gladoffice/cloud-storage/github-site'
import { failureOf, siteFiles } from '@gladoffice/cloud-storage/site'
import { isRepository, type GithubSite } from '@gladoffice/platform/github-place'
import type {
  GithubPublished,
  PublishFailure,
  PublishResult,
  PublishStatus,
} from '@gladoffice/platform/publish-site'
import type { SignInService } from '@gladoffice/platform/sign-in'
import { isSiteName, type SitePlace } from '@gladoffice/platform/site-place'
import type { Confirmation } from './addon'
import { SignIns, type SignInOptions } from './sign-in'
import { words } from './words'

interface PublisherOptions extends SignInOptions {
  confirm: (text: Confirmation) => Promise<boolean>
  progress: (sent: { done: number; total: number }) => void
  /** the system's language, for the dialog */
  language: () => string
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
  /** GitHub's objects sent before: a publish that was cut off goes on where it was */
  private readonly sent = new Set<string>()
  readonly signIns: SignIns

  constructor(private readonly options: PublisherOptions) {
    this.signIns = new SignIns(options)
  }

  /** the session's guard lets requests out only while a publish the person agreed to runs */
  requesting = false
  /** hears that GitHub's token is forgotten: who still holds it lets it go */
  onForget = () => {}

  /** whether there is a token, who is signed in, and whether it ends with this run: never the token */
  status(service: SignInService = 'cloudflare'): Promise<PublishStatus> {
    return this.signIns.status(service)
  }

  private async run<T>(
    service: SignInService,
    given: string | null,
    question: (word: ReturnType<typeof words>) => string,
    send: (run: Run) => Promise<T>,
  ): Promise<T | PublishFailure> {
    const { noNetwork, confirm, progress, language, fetch } = this.options
    const { keeper } = this.signIns
    const pasted = given?.trim()
    if (this.running) throw new Error('Refused: a website is being published.')
    if (noNetwork()) return { failed: 'offline' }
    const running = (this.running = new AbortController())
    try {
      if (!pasted && !(await keeper.status(service)).token) return { failed: 'token' }
      const word = words(language())
      const agreed = await confirm({
        title: word('publishTitle'),
        message: question(word),
        allow: word('publishAllow'),
        cancel: word('cancel'),
      })
      if (!agreed) return { failed: 'cancelled' }
      if (noNetwork()) return { failed: 'offline' }
      const token = pasted || (await keeper.token(service))
      if (!token) return { failed: 'token' }
      this.requesting = true
      const done = await send({
        token,
        fetch: keeper.lasting(service, fetch),
        signal: running.signal,
        onProgress: (sent, total) => progress({ done: sent, total }),
      })
      if (pasted) await keeper.paste(service, pasted)
      return done
    } catch (error) {
      return failureOf(pasted ? error : await keeper.ended(service, error))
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
    account?: string | null,
  ): Promise<PublishResult | PublishFailure> {
    if (!isSiteName(name)) return { failed: 'name' }
    const { wait } = this.options
    return this.run(
      'cloudflare',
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
          account: account ?? undefined,
          published: published ?? undefined,
        }),
    )
  }

  async publishGithub(
    site: GithubSite,
    document: string,
    given: string | null,
    zip: Uint8Array,
  ): Promise<GithubPublished | PublishFailure> {
    // the question shows it: nothing but a repository's name may stand there
    if (!isRepository(site.repository)) return { failed: 'name' }
    return this.run(
      'github',
      given,
      (word) => `${word('publishGithubLead')}\n\n${site.repository}`,
      (run) =>
        publishToGithub({
          ...run,
          files: siteFiles(zip),
          site,
          document,
          sent: this.sent,
        }),
    )
  }

  /** ends what runs, a sign-in too; a renewal goes on, as its answer must be kept */
  cancel(): void {
    this.running?.abort()
    this.signIns.cancel()
  }

  async forget(service: SignInService = 'cloudflare'): Promise<void> {
    if (service === 'github') this.onForget()
    await this.signIns.keeper.forget(service)
  }

  async forgetAll(): Promise<void> {
    await Promise.allSettled([this.forget('cloudflare'), this.forget('github')])
  }

  commands() {
    return {
      ...this.signIns.commands(),
      publish_status: () => this.status(),
      publish_site: (
        name: string,
        token: string | null,
        published: SitePlace | null,
        account: string | null,
        zip: Uint8Array,
      ) => this.publish(name, token, published, zip, account),
      publish_forget_token: () => this.forget(),
      publish_github_status: () => this.status('github'),
      publish_github: this.publishGithub.bind(this),
      publish_github_forget_token: () => this.forget('github'),
      publish_cancel: () => this.cancel(),
    }
  }
}
