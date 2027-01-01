// SPDX-License-Identifier: Apache-2.0
// Signing in with GitHub and Cloudflare in place of a pasted token (docs/spec/publish-sign-in.md, 3), for
// the desktop app's main process and the CLI. No secret is involved.
import type { PublishReason } from '@gladoffice/platform/publish-site'
import type { SignInChoice, SignInService } from '@gladoffice/platform/sign-in'
import { cloudflareRequests } from './cloudflare-site'
import { githubRequests } from './github-repo'
import { pkce, randomName } from './pkce'
import { CLOUDFLARE_SCOPES, type SignInClients } from './sign-in-clients'
import { jsonRequest, PublishError } from './site'

const CLOUDFLARE = 'https://dash.cloudflare.com/oauth2'
const GITHUB_TOKENS = 'https://github.com/login/oauth/access_token'
/** the only page a person is sent to with a code, whatever an answer says */
const GITHUB_DEVICE = 'https://github.com/login/device'
const REQUEST_MS = 30_000
/** the person waits for it, and is signed out here already */
const REVOKE_MS = 5_000
/** a token that ends sooner than this is renewed before it is used */
const SPARE_MS = 5 * 60_000

export interface Tokens {
  access?: string | undefined
  refresh?: string | undefined
  /** when the access token ends, in ms since 1970; none: it does not */
  until?: number | undefined
}
interface SignedIn extends Tokens {
  /** who, as the service names them; '' when it names nobody or several */
  as: string
}

export interface Asking {
  client: string
  fetch: typeof fetch
  signal?: AbortSignal | undefined
  /** replaced in tests */
  wait?: ((seconds: number) => Promise<void>) | undefined
  now?: (() => number) | undefined
}

type Said = Record<string, unknown>
const textOf = (value: unknown) => (typeof value === 'string' ? value : '')

/** An answer of a sign-in endpoint, also one that says no: GitHub does so with the status 200. */
async function ask(
  { fetch, signal }: Pick<Asking, 'fetch' | 'signal'>,
  address: string,
  form: Record<string, string>,
): Promise<Said> {
  const lost = () => new PublishError(signal?.aborted ? 'cancelled' : 'offline')
  if (signal?.aborted) throw lost()
  const limit = AbortSignal.timeout(REQUEST_MS)
  let status: number
  let text: string
  try {
    const answer = await fetch(address, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams(form).toString(),
      redirect: 'error',
      cache: 'no-store',
      credentials: 'omit',
      signal: signal ? AbortSignal.any([signal, limit]) : limit,
    })
    status = answer.status
    text = await answer.text()
  } catch {
    throw lost()
  }
  if (status === 429 || status >= 500) throw new PublishError('busy')
  try {
    const said = JSON.parse(text) as unknown
    if (said && typeof said === 'object') return said as Said
  } catch {
    // a proxy's page: the status alone tells
  }
  throw new PublishError('refused', `HTTP ${status}`)
}

const refused = (said: Said, reasons: Record<string, PublishReason> = {}) => {
  const reason = Object.hasOwn(reasons, textOf(said.error))
    ? reasons[textOf(said.error)]!
    : 'refused'
  const words = textOf(said.error_description) || textOf(said.error) || 'an answer without a token'
  return new PublishError(reason, reason === 'refused' ? words.slice(0, 300) : undefined)
}

function tokensIn(said: Said, now: () => number): Tokens | undefined {
  const access = textOf(said.access_token)
  if (!access) return undefined
  return {
    access,
    refresh: textOf(said.refresh_token) || undefined,
    until: typeof said.expires_in === 'number' ? now() + said.expires_in * 1000 : undefined,
  }
}

export interface Device {
  /** never shown: whoever has it gets the tokens */
  device: string
  code: string
  address: string
  until: number
  seconds: number
}

export async function githubCode(asking: Asking): Promise<Device> {
  const { client, now = Date.now } = asking
  const said = await ask(asking, 'https://github.com/login/device/code', { client_id: client })
  const [device, code] = [textOf(said.device_code), textOf(said.user_code)]
  if (!device || !code) throw refused(said)
  return {
    device,
    code,
    address: GITHUB_DEVICE,
    until: now() + (Number(said.expires_in) || 900) * 1000,
    seconds: Number(said.interval) || 5,
  }
}

const sleep = (seconds: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, seconds * 1000))

/** Waits until the person has typed the code in. */
export async function githubGrant(device: Device, asking: Asking): Promise<Tokens> {
  const { client, signal, wait = sleep, now = Date.now } = asking
  const stopped = new Promise<void>((resolve) =>
    signal?.addEventListener('abort', () => resolve(), { once: true }),
  )
  for (let { seconds } = device; ;) {
    await Promise.race([wait(seconds), stopped])
    if (now() >= device.until) throw new PublishError('expired')
    let said: Said
    try {
      said = await ask(asking, GITHUB_TOKENS, {
        client_id: client,
        device_code: device.device,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      })
    } catch (error) {
      // a computer that slept, or a train's tunnel: the code still holds
      if (/^(?:offline|busy)$/.test((error as PublishError).reason)) continue
      throw error
    }
    const tokens = tokensIn(said, now)
    if (tokens) return tokens
    if (said.error === 'slow_down') seconds = Math.max(seconds + 5, Number(said.interval) || 0)
    else if (said.error !== 'authorization_pending')
      throw refused(said, { access_denied: 'denied', expired_token: 'expired' })
  }
}

interface CloudflareAsk {
  address: string
  verifier: string
  redirect: string
}

/** Cloudflare's page for the sign-in; `listen` answers where its answer with this state is heard. */
export async function cloudflareAsk(
  client: string,
  listen: (state: string) => Promise<string>,
): Promise<CloudflareAsk> {
  const { verifier, challenge } = await pkce()
  const state = randomName()
  const redirect = await listen(state)
  const address = `${CLOUDFLARE}/auth?${new URLSearchParams({
    response_type: 'code',
    client_id: client,
    redirect_uri: redirect,
    // the last one brings the refresh token
    scope: [...CLOUDFLARE_SCOPES, 'offline_access'].join(' '),
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  })}`
  return { address, verifier, redirect }
}

/** Tokens for what the browser came back with. */
export async function cloudflareGrant(
  asked: CloudflareAsk,
  came: URLSearchParams,
  asking: Asking,
): Promise<Tokens> {
  const code = came.get('code')
  if (!code) throw refused(Object.fromEntries(came), { access_denied: 'denied' })
  const said = await ask(asking, `${CLOUDFLARE}/token`, {
    grant_type: 'authorization_code',
    client_id: asking.client,
    code,
    redirect_uri: asked.redirect,
    code_verifier: asked.verifier,
  })
  const tokens = tokensIn(said, asking.now ?? Date.now)
  if (!tokens) throw refused(said)
  return tokens
}

/** a kept text that is a sign-in; a pasted token is none */
function signInIn(text: string | undefined): SignedIn | undefined {
  if (!text?.startsWith('{')) return undefined
  try {
    const { access, refresh, until, as } = JSON.parse(text) as Said
    return {
      access: textOf(access) || undefined,
      refresh: textOf(refresh) || undefined,
      until: typeof until === 'number' ? until : undefined,
      as: textOf(as),
    }
  } catch {
    return undefined
  }
}

export interface KeeperOptions {
  clients: SignInClients
  /** one text for each service: a pasted token or a sign-in */
  store: {
    read(service: SignInService): Promise<string | undefined>
    write(service: SignInService, text: string): Promise<void>
    remove(service: SignInService): Promise<void>
  }
  /** the most characters the store takes; a longer sign-in goes there without its access token */
  longest?: number | undefined
  fetch: typeof fetch
  /** runs `work` while no other process renews; without it this process is the only one */
  alone?: (<T>(work: () => Promise<T>) => Promise<T>) | undefined
  wait?: Asking['wait']
  now?: (() => number) | undefined
}

export type SignInKeeper = ReturnType<typeof signInKeeper>

/** The kept tokens of both services: who is signed in, and a token that lasts. */
export function signInKeeper(options: KeeperOptions) {
  const { clients, store, longest = Infinity, fetch, wait } = options
  const { alone = (work) => work(), now = Date.now } = options
  /** access tokens the store had no room for */
  const held = new Map<string, Tokens>()
  /** the access tokens given out: a request that still has an old one gets the one of now */
  const given = new Set<string>()
  let turn: Promise<unknown> = Promise.resolve()
  let waiting = 0

  /** a refresh token works once, so whoever changes what is kept waits for the one before */
  function inTurn<T>(work: () => Promise<T>): Promise<T> {
    const mine = turn.then(() => alone(work))
    waiting++
    turn = mine.catch(() => {}).then(() => waiting--)
    return mine
  }

  async function read(service: SignInService) {
    const text = await store.read(service)
    const found = signInIn(text)
    const more = found?.refresh && !found.access ? held.get(found.refresh) : undefined
    return { text, signed: found && { ...found, ...more } }
  }

  async function write(service: SignInService, signed: SignedIn): Promise<void> {
    let text = JSON.stringify(signed)
    if (text.length > longest && signed.refresh) {
      held.set(signed.refresh, signed)
      text = JSON.stringify({ refresh: signed.refresh, as: signed.as })
    }
    await store.write(service, text)
  }

  const fresh = ({ access, until }: Tokens) =>
    access && (until === undefined || until - now() > SPARE_MS) ? access : undefined

  async function renewed(service: SignInService, { refresh }: SignedIn): Promise<Tokens> {
    if (!refresh) throw new PublishError('signed-out')
    const said = await ask(
      { fetch },
      service === 'github' ? GITHUB_TOKENS : `${CLOUDFLARE}/token`,
      { grant_type: 'refresh_token', client_id: clients[service], refresh_token: refresh },
    )
    const tokens = tokensIn(said, now)
    if (tokens) return { ...tokens, refresh: tokens.refresh ?? refresh }
    throw refused(said, { bad_refresh_token: 'signed-out', invalid_grant: 'signed-out' })
  }

  /** the token to use now: the pasted one, or the sign-in's, renewed when it is about to end */
  async function token(service: SignInService): Promise<string | undefined> {
    const { text, signed } = await read(service)
    if (!signed) return text
    let access = fresh(signed)
    access ??= await inTurn(async () => {
      // the one before may have renewed it, or signed out
      const { text, signed } = await read(service)
      if (!signed) return text
      const still = fresh(signed)
      if (still) return still
      try {
        const tokens = await renewed(service, signed)
        await write(service, { ...tokens, as: signed.as })
        return tokens.access
      } catch (error) {
        if ((error as PublishError).reason === 'signed-out') await store.remove(service)
        throw error
      }
    })
    if (access) given.add(access)
    return access
  }

  /** `through` for a long work: each request with a token given before takes the one of now */
  const lasting = (service: SignInService, through: typeof fetch): typeof fetch =>
    (async (input: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers)
      const used = headers.get('Authorization')?.replace(/^Bearer /, '')
      if (used && given.has(used)) {
        const now = await token(service)
        if (!now) throw new PublishError('signed-out')
        headers.set('Authorization', `Bearer ${now}`)
      }
      return through(input, { ...init, headers })
    }) as typeof fetch

  /** the repositories the app may write to, or the accounts the person picked */
  async function choices(service: SignInService, access?: string): Promise<SignInChoice[]> {
    const using = access ?? (await token(service))
    if (!using) throw new PublishError('signed-out')
    if (service === 'cloudflare') {
      const { ask } = cloudflareRequests({ token: using, fetch, wait })
      const { result } = await ask<{ result?: SignInChoice[] }>('/accounts?per_page=50')
      return (result ?? []).map(({ id, name }) => ({ id, name }))
    }
    const { ask } = githubRequests({ token: using, fetch, wait })
    /** all pages of a list, up to a thousand */
    async function all<T>(path: string, name: string): Promise<T[]> {
      const found: T[] = []
      for (let page = 1; page <= 10; page++) {
        const part = (await ask<Record<string, T[]>>(`${path}?per_page=100&page=${page}`))[name]
        found.push(...(part ?? []))
        if ((part?.length ?? 0) < 100) break
      }
      return found
    }
    interface Repository {
      full_name: string
      archived?: boolean
      permissions?: { push?: boolean }
    }
    const names: string[] = []
    for (const { id } of await all<{ id: number }>('/user/installations', 'installations'))
      for (const each of await all<Repository>(
        `/user/installations/${id}/repositories`,
        'repositories',
      ))
        if (!each.archived && each.permissions?.push !== false) names.push(each.full_name)
    return names.sort((a, b) => a.localeCompare(b, 'en')).map((name) => ({ id: name, name }))
  }

  async function nameOf(service: SignInService, access: string): Promise<string> {
    if (service === 'github') {
      const { ask } = githubRequests({ token: access, fetch, wait })
      return textOf((await ask<Said>('/user')).login)
    }
    const accounts = await choices(service, access)
    return accounts.length === 1 ? accounts[0]!.name : ''
  }

  return {
    /** whether something is kept, and who is signed in when it is a sign-in */
    async status(service: SignInService): Promise<{ token: boolean; as?: string }> {
      const { text, signed } = await read(service)
      return { token: !!text, ...(signed ? { as: signed.as } : {}) }
    },
    token,
    lasting,
    choices: (service: SignInService) => choices(service),
    /** keeps a pasted token, in place of what was there */
    paste: (service: SignInService, token: string) => inTurn(() => store.write(service, token)),

    /** keeps a new sign-in, in place of what was there, unless `signal` ends it; answers who it is */
    async keep(service: SignInService, tokens: Tokens, signal?: AbortSignal): Promise<string> {
      // it is kept without a name rather than lost
      const as = await nameOf(service, tokens.access!).catch(() => '')
      await inTurn(async () => {
        if (signal?.aborted) throw new PublishError('cancelled')
        await write(service, { ...tokens, as })
      })
      return as
    },

    /** what is being renewed or kept, until it is; none: nothing is */
    writing: (): Promise<unknown> | undefined => (waiting ? turn : undefined),

    /** Turns "not accepted" into "signed out" for a sign-in, which was ended at the service. */
    async ended(service: SignInService, error: unknown): Promise<unknown> {
      if (!(error instanceof PublishError) || error.reason !== 'token') return error
      if (!(await read(service)).signed) return error
      await inTurn(() => store.remove(service))
      const { placed } = error
      return Object.assign(new PublishError('signed-out'), placed && { placed })
    },

    /** Forgets what is kept, then tells the service, unless it cannot be reached. */
    async forget(service: SignInService): Promise<void> {
      const { signed } = await inTurn(async () => {
        const found = await read(service)
        await store.remove(service)
        return found
      })
      if (!signed) return
      const tokens = [signed.refresh, signed.access].filter((each) => each !== undefined)
      const signal = AbortSignal.timeout(REVOKE_MS)
      if (service === 'github')
        await fetch('https://api.github.com/credentials/revoke', {
          ...jsonRequest('POST', { credentials: tokens }),
          signal,
        }).catch(() => {})
      else if (tokens[0])
        await fetch(`${CLOUDFLARE}/revoke`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ client_id: clients.cloudflare, token: tokens[0] }).toString(),
          signal,
        }).catch(() => {})
    },
  }
}
