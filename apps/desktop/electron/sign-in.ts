// SPDX-License-Identifier: Apache-2.0
// Signing in with GitHub or Cloudflare to publish (docs/spec/publish-sign-in.md, 4), and what is kept of
// it: the page hears a code, a name and the repositories, never a token.
import { cloudflareSignIn } from '@gladoffice/cloud-storage/cloudflare-sign-in'
import {
  githubCode,
  githubGrant,
  signInKeeper,
  type KeeperOptions,
  type SignInKeeper,
  type Tokens,
} from '@gladoffice/cloud-storage/sign-in'
import { SIGN_IN_CLIENTS, type SignInClients } from '@gladoffice/cloud-storage/sign-in-clients'
import { failureOf, PublishError } from '@gladoffice/cloud-storage/site'
import type { PublishFailure, PublishStatus } from '@gladoffice/platform/publish-site'
import type { SignInChoice, SignInService, SignInStep } from '@gladoffice/platform/sign-in'

/** the keychain's entries (native/core/src/keychain.rs, ENTRIES) */
const ENTRIES = { cloudflare: 'cloudflare-token', github: 'github-token' } as const

/** what the keychain takes (keychain.rs, MAX_SECRET_UNITS) */
const LONGEST = 1200

export interface SignInOptions {
  addon: {
    keychain_get(name: string): Promise<string | null>
    keychain_set(name: string, secret: string): Promise<void>
    keychain_delete(name: string): Promise<void>
  }
  fetch: typeof fetch
  noNetwork: () => boolean
  /** opens the system's browser */
  open?: (address: string) => Promise<void>
  clients?: SignInClients
  ports?: readonly number[]
  wait?: KeeperOptions['wait']
  now?: KeeperOptions['now']
}

const said = <T>(work: Promise<T>): Promise<T | PublishFailure> => work.catch(failureOf)

export class SignIns {
  readonly keeper: SignInKeeper
  private readonly clients: SignInClients
  /** what this run keeps, when the system has no keychain */
  private readonly held = new Map<SignInService, string>()
  private running = 0
  private trip: { stop: AbortController; end: Promise<{ as: string }> } | undefined

  constructor(private readonly options: SignInOptions) {
    const { addon, wait, now, clients = SIGN_IN_CLIENTS } = options
    this.clients = clients
    this.keeper = signInKeeper({
      clients,
      fetch: this.fetch,
      longest: LONGEST,
      wait,
      now,
      store: {
        read: async (service) =>
          this.held.get(service) ??
          (await addon.keychain_get(ENTRIES[service]).catch(() => null)) ??
          undefined,
        write: async (service, text) => {
          this.held.delete(service)
          await addon
            .keychain_set(ENTRIES[service], text)
            .catch(() => void this.held.set(service, text))
        },
        remove: async (service) => {
          const here = this.held.delete(service)
          await addon.keychain_delete(ENTRIES[service]).catch((error: unknown) => {
            if (!here) throw error
          })
        },
      },
    })
  }

  /** the session's guard lets a sign-in's requests out only while one runs */
  get requesting(): boolean {
    return this.running > 0
  }

  private readonly fetch = (async (address: string, init?: RequestInit) => {
    if (this.options.noNetwork()) throw new Error('offline')
    this.running++
    try {
      return await this.options.fetch(address, init)
    } finally {
      this.running--
    }
  }) as typeof fetch

  async status(service: SignInService): Promise<PublishStatus> {
    const kept = await this.keeper.status(service)
    return {
      ...kept,
      session: this.held.has(service),
      ...(this.clients[service] ? { signIn: true } : {}),
    }
  }

  private async begin(
    service: SignInService,
    done: string,
    signal: AbortSignal,
  ): Promise<{ step: SignInStep; tokens: Promise<Tokens> }> {
    const { noNetwork, open, ports, wait, now } = this.options
    const client = this.clients[service]
    if (!client) throw new Error('Refused: this build has no sign-in.')
    if (noNetwork()) throw new PublishError('offline')
    const asking = { client, fetch: this.fetch, signal, wait, now }
    if (service === 'github') {
      const device = await githubCode(asking)
      const { address, code } = device
      return { step: { address, code }, tokens: githubGrant(device, asking) }
    }
    const { address, tokens } = await cloudflareSignIn(asking, done, ports ? { ports } : {})
    // without a browser the page's own link is left
    void open?.(address).catch(() => {})
    return { step: { address }, tokens }
  }

  /** Begins a sign-in in place of one that runs; `done` is what the browser says at the end. */
  start(service: SignInService, done: string): Promise<SignInStep | PublishFailure> {
    this.cancel()
    const stop = new AbortController()
    const begun = this.begin(service, done, stop.signal)
    const end = begun.then(async (begun) => {
      const tokens = await begun.tokens
      return { as: await this.keeper.keep(service, tokens, stop.signal) }
    })
    end.catch(() => {})
    this.trip = { stop, end }
    return said(begun.then(({ step }) => step))
  }

  async end(): Promise<{ as: string } | PublishFailure> {
    return this.trip ? said(this.trip.end) : { failed: 'cancelled' }
  }

  cancel(): void {
    this.trip?.stop.abort()
    this.trip = undefined
  }

  /**
   * What the app's end waits for, `longest` ms at most: a renewal has used up the refresh token that is
   * kept, so without its answer the person would have to sign in again. None: nothing to wait for.
   */
  writing(longest = 5_000): Promise<unknown> | undefined {
    const written = this.keeper.writing()
    return written && Promise.race([written, new Promise((end) => setTimeout(end, longest))])
  }

  async choices(service: SignInService): Promise<SignInChoice[] | PublishFailure> {
    if (this.options.noNetwork()) return { failed: 'offline' }
    return said(
      this.keeper.choices(service).catch(async (error: unknown) => {
        throw await this.keeper.ended(service, error)
      }),
    )
  }

  commands() {
    return {
      sign_in_start: this.start.bind(this),
      sign_in_end: () => this.end(),
      sign_in_cancel: () => this.cancel(),
      sign_in_choices: this.choices.bind(this),
    }
  }
}
