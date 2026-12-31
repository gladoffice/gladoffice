// SPDX-License-Identifier: Apache-2.0
// The sign-ins of GitHub and Cloudflare (docs/spec/publish-sign-in.md, 3) as a `fetch`: tokens that end,
// refresh tokens that work once. A request with a token of a sign-in goes on to the fakes of their APIs.
// The desktop app's and the CLI's tests use it too.
import { createHash } from 'node:crypto'
import { SIGN_IN_CLIENTS } from '../src/sign-in-clients'
import { ACCOUNT, fakeCloudflare, TOKEN } from './fake-cloudflare'
import { fakeGithub, GITHUB_TOKEN } from './fake-github'

export const CLIENTS = SIGN_IN_CLIENTS
const HOUR = 3_600_000

type Service = keyof typeof CLIENTS

export function fakeSignIn({ start = Date.parse('2026-12-31') } = {}) {
  const github = fakeGithub('ada/bakery', { 'README.md': '' })
  const cloudflare = fakeCloudflare()
  const state = {
    now: start,
    /** what GitHub says to each question for the token; then the person has agreed */
    says: [] as (string | 'cut')[],
    /** GitHub's repositories by installation */
    installations: [[{ full_name: 'ada/bakery' }]] as {
      full_name: string
      archived?: boolean
      permissions?: { push: boolean }
    }[][],
    accounts: [{ id: ACCOUNT, name: 'Home' }],
    /** makes tokens as long as this */
    length: 0,
    cut: false,
    /** what an answer waits for */
    before: undefined as ((address: string) => unknown) | undefined,
  }
  /** `METHOD address` of each request, and the forms sent */
  const log: string[] = []
  const forms: Record<string, string>[] = []
  const revoked: string[] = []
  const live = new Map<string, { service: Service; until: number }>()
  const refreshes = new Map<string, { service: Service; access: string }>()
  const codes = new Map<string, { challenge: string; redirect: string }>()
  let made = 0

  function tokens(service: Service) {
    const access = `${service}-access-${++made}`.padEnd(state.length, 'x')
    const refresh = `${service}-refresh-${made}`
    live.set(access, { service, until: state.now + 8 * HOUR })
    refreshes.set(refresh, { service, access })
    return {
      access_token: access,
      refresh_token: refresh,
      expires_in: 28_800,
      token_type: 'bearer',
    }
  }
  function renew(service: Service, form: Record<string, string>) {
    const known = refreshes.get(form.refresh_token!)
    if (known?.service !== service) return undefined
    refreshes.delete(form.refresh_token!)
    live.delete(known.access)
    return tokens(service)
  }

  async function answer(address: string, request: Request): Promise<Response> {
    const { pathname, search } = new URL(address)
    if (request.method === 'POST' && address.includes('credentials/revoke')) {
      if (request.headers.get('Authorization')) return new Response('', { status: 403 })
      revoked.push(...((await request.json()) as { credentials: string[] }).credentials)
      return Response.json({}, { status: 202 })
    }
    if (/^https:\/\/(?:github|dash\.cloudflare)\.com\//.test(address)) {
      const form = Object.fromEntries(new URLSearchParams(await request.text()))
      forms.push(form)
      if (pathname === '/oauth2/revoke') return (revoked.push(form.token!), new Response(''))
      const service = pathname.startsWith('/oauth2') ? 'cloudflare' : 'github'
      if (form.client_id !== CLIENTS[service] || 'client_secret' in form)
        return Response.json({ error: 'incorrect_client_credentials' })
      if (pathname === '/login/device/code')
        return Response.json({
          device_code: 'device-1',
          user_code: 'WDJB-MJHT',
          verification_uri: 'https://elsewhere.example/',
          expires_in: 900,
          interval: 5,
        })
      if (form.grant_type === 'refresh_token') {
        const renewed = renew(service, form)
        if (renewed) return Response.json(renewed)
        return service === 'github'
          ? Response.json({ error: 'bad_refresh_token' })
          : Response.json({ error: 'invalid_grant' }, { status: 400 })
      }
      if (service === 'github') {
        const error = state.says.shift()
        if (error === 'cut') throw new TypeError('fetch failed')
        return Response.json(error ? { error } : tokens('github'))
      }
      const asked = codes.get(form.code!)
      codes.delete(form.code!)
      const challenge = createHash('sha256').update(form.code_verifier!).digest('base64url')
      return asked?.challenge === challenge && asked.redirect === form.redirect_uri
        ? Response.json(tokens('cloudflare'))
        : Response.json({ error: 'invalid_grant' }, { status: 400 })
    }
    const service = address.startsWith('https://api.github.com/') ? 'github' : 'cloudflare'
    const inner = service === 'github' ? github : cloudflare
    const bearer = request.headers.get('Authorization')?.replace('Bearer ', '') ?? ''
    const token = live.get(bearer)
    const good = token?.service === service && token.until > state.now
    if (good && pathname === '/user') return Response.json({ login: 'ada' })
    if (good && pathname === '/user/installations')
      return Response.json({ installations: state.installations.map((_, id) => ({ id })) })
    const [, installation] = /^\/user\/installations\/(\d+)\/repositories$/.exec(pathname) ?? []
    if (good && installation)
      return Response.json({ repositories: state.installations[Number(installation)] })
    if (good && pathname === '/client/v4/accounts')
      return Response.json({ success: true, result: state.accounts })
    const headers = new Headers(request.headers)
    if (good) headers.set('Authorization', `Bearer ${service === 'github' ? GITHUB_TOKEN : TOKEN}`)
    const init: RequestInit = { method: request.method, headers }
    if (request.method !== 'GET') init.body = await request.arrayBuffer()
    return inner.fetch(`${new URL(address).origin}${pathname}${search}`, init)
  }

  return {
    github,
    cloudflare,
    state,
    log,
    forms,
    revoked,
    /** the services end every token they gave */
    end() {
      live.clear()
      refreshes.clear()
    },
    /** the person agrees at Cloudflare: where the browser goes then */
    agree(address: string, said: Record<string, string> = {}) {
      const asked = new URL(address).searchParams
      const redirect = asked.get('redirect_uri')!
      codes.set('code-1', { challenge: asked.get('code_challenge')!, redirect })
      const back = {
        state: asked.get('state')!,
        ...(said.error ? {} : { code: 'code-1' }),
        ...said,
      }
      return `${redirect}?${new URLSearchParams(back)}`
    },
    fetch: (async (address: string, init?: RequestInit) => {
      init?.signal?.throwIfAborted()
      const request = new Request(address, init)
      log.push(`${request.method} ${address.split('?')[0]}`)
      if (state.cut) throw new TypeError('fetch failed')
      await state.before?.(address)
      return answer(address, request)
    }) as typeof fetch,
  }
}
