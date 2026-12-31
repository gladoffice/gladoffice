// SPDX-License-Identifier: Apache-2.0
// docs/spec/publish-sign-in.md, 3. The services are our own fakes; nothing leaves the computer.
import { expect, it, vi } from 'vitest'
import { cloudflareSignIn } from '../src/cloudflare-sign-in'
import { githubRequests } from '../src/github-repo'
import { githubCode, githubGrant, signInKeeper } from '../src/sign-in'
import { PublishError } from '../src/site'
import { ACCOUNT } from './fake-cloudflare'
import { CLIENTS, fakeSignIn } from './fake-sign-in'

const HOUR = 3_600_000

function setup() {
  const fake = fakeSignIn()
  const kept = new Map<string, string>()
  const waited: number[] = []
  const wait = async (seconds: number) => void waited.push(seconds)
  const now = () => fake.state.now
  const keeper = signInKeeper({
    clients: CLIENTS,
    fetch: fake.fetch,
    longest: 1_200,
    now,
    wait,
    store: {
      read: async (service) => kept.get(service),
      write: async (service, text) => void kept.set(service, text),
      remove: async (service) => void kept.delete(service),
    },
  })
  const asking = (signal?: AbortSignal) => ({
    client: CLIENTS.github,
    fetch: fake.fetch,
    signal,
    now,
    wait,
  })
  const github = async () => githubGrant(await githubCode(asking()), asking())
  const renewals = () =>
    fake.forms.filter(({ grant_type }) => grant_type === 'refresh_token').length
  return { ...fake, kept, waited, keeper, asking, github, renewals }
}

it('GitHub’s code is waited for, no faster than it says', async () => {
  const { state, asking, waited, forms } = setup()
  const device = await githubCode(asking())
  expect(device).toMatchObject({ code: 'WDJB-MJHT', address: 'https://github.com/login/device' })
  state.says.push('authorization_pending', 'slow_down', 'authorization_pending')
  const tokens = await githubGrant(device, asking())
  expect(tokens).toMatchObject({ access: 'github-access-1', until: state.now + 8 * HOUR })
  expect(waited).toEqual([5, 5, 10, 10])
  expect(forms.at(-1)).toEqual({
    client_id: CLIENTS.github,
    device_code: 'device-1',
    grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
  })
})

it('a denied, an expired and a cancelled sign-in at GitHub end with their reason', async () => {
  const { state, github, asking } = setup()
  state.says.push('access_denied')
  await expect(github()).rejects.toMatchObject({ reason: 'denied' })
  state.says.push('expired_token')
  await expect(github()).rejects.toMatchObject({ reason: 'expired' })
  state.says.push('device_flow_disabled')
  await expect(github()).rejects.toMatchObject({
    reason: 'refused',
    detail: 'device_flow_disabled',
  })

  const device = await githubCode(asking())
  state.now = device.until
  await expect(githubGrant(device, asking())).rejects.toMatchObject({ reason: 'expired' })
  state.now -= HOUR
  const stop = new AbortController()
  const asked = githubGrant(device, { ...asking(stop.signal), wait: () => new Promise(() => {}) })
  stop.abort()
  await expect(asked).rejects.toMatchObject({ reason: 'cancelled' })
})

it('a lost connection while waiting is not the end', async () => {
  const { state, github } = setup()
  state.says.push('cut', 'authorization_pending', 'cut')
  expect(await github()).toMatchObject({ access: 'github-access-1' })
})

it('Cloudflare’s code is exchanged with the verifier, and without a secret', async () => {
  const { agree, asking, forms } = setup()
  const asks = { ...asking(), client: CLIENTS.cloudflare }
  const { address, tokens } = await cloudflareSignIn(asks, 'Done', { ports: [0] })
  const page = new URL(address)
  expect(page.origin + page.pathname).toBe('https://dash.cloudflare.com/oauth2/auth')
  expect(Object.fromEntries(page.searchParams)).toMatchObject({
    response_type: 'code',
    client_id: CLIENTS.cloudflare,
    scope: 'workers-scripts.admin account-settings.read offline_access',
    code_challenge_method: 'S256',
  })
  expect(await (await fetch(agree(address))).text()).toBe('Done')
  expect(await tokens).toMatchObject({ access: 'cloudflare-access-1' })
  expect(Object.keys(forms[0]!).sort()).toEqual([
    'client_id',
    'code',
    'code_verifier',
    'grant_type',
    'redirect_uri',
  ])

  const denied = await cloudflareSignIn(asks, 'Done', { ports: [0] })
  await fetch(agree(denied.address, { error: 'access_denied' }))
  await expect(denied.tokens).rejects.toMatchObject({ reason: 'denied' })
  // on a busy computer it is over before the listener is open
  const late = cloudflareSignIn(asks, 'Done', { ports: [0], patience: 5 })
  await expect(late.then(({ tokens }) => tokens)).rejects.toMatchObject({ reason: 'expired' })
})

it('a sign-in is kept with its name, a pasted token as it is', async () => {
  const { kept, state, keeper, github, log } = setup()
  expect(await keeper.status('github')).toEqual({ token: false })
  await keeper.paste('github', 'ghp_1')
  expect(await keeper.status('github')).toEqual({ token: true })
  expect(await keeper.token('github')).toBe('ghp_1')
  expect(log).toEqual([])
  expect(await keeper.keep('github', await github())).toBe('ada')
  expect(await keeper.status('github')).toEqual({ token: true, as: 'ada' })
  expect(await keeper.token('github')).toBe('github-access-1')
  expect([...kept.keys()]).toEqual(['github'])
  // it cannot be named just now: it is one all the same
  const again = await github()
  state.cut = true
  expect(await keeper.keep('github', again)).toBe('')
  expect(await keeper.status('github')).toEqual({ token: true, as: '' })
})

it('a token that is about to end is renewed once, whoever asks', async () => {
  const { state, keeper, github, renewals } = setup()
  await keeper.keep('github', await github())
  state.now += 8 * HOUR - 60_000
  const tokens = await Promise.all([keeper.token('github'), keeper.token('github')])
  expect(tokens).toEqual(['github-access-2', 'github-access-2'])
  expect(renewals()).toBe(1)
  expect(await keeper.status('github')).toEqual({ token: true, as: 'ada' })
  state.now += 8 * HOUR
  expect(await keeper.token('github')).toBe('github-access-3')
})

it('a request in a long publish takes the token of now', async () => {
  const { state, keeper, github } = setup()
  await keeper.keep('github', await github())
  const used: (string | null)[] = []
  const through = vi.fn(async (_: string, init?: RequestInit) => {
    used.push(new Headers(init?.headers).get('Authorization'))
    return new Response()
  }) as unknown as typeof fetch
  const lasting = keeper.lasting('github', through)
  const headers = { Authorization: `Bearer ${await keeper.token('github')}` }
  await lasting('https://api.github.com/a', { headers })
  state.now += 9 * HOUR
  await lasting('https://api.github.com/b', { headers })
  // an upload's own key, and a pasted token, stay
  await lasting('https://api.github.com/c', { headers: { Authorization: 'Bearer upload' } })
  expect(used).toEqual(['Bearer github-access-1', 'Bearer github-access-2', 'Bearer upload'])
})

it('a sign-in that has ended is removed, a lost connection removes nothing', async () => {
  const { state, keeper, github, end } = setup()
  await keeper.keep('github', await github())
  state.now += 9 * HOUR
  state.cut = true
  await expect(keeper.token('github')).rejects.toMatchObject({ reason: 'offline' })
  expect(await keeper.status('github')).toEqual({ token: true, as: 'ada' })
  state.cut = false
  end()
  await expect(keeper.token('github')).rejects.toMatchObject({ reason: 'signed-out' })
  expect(await keeper.status('github')).toEqual({ token: false })

  // ended at GitHub while the token would still hold
  await keeper.keep('github', await github())
  end()
  const refused = await keeper.choices('github').catch((error: unknown) => error)
  expect(refused).toMatchObject({ reason: 'token' })
  expect(await keeper.ended('github', refused)).toMatchObject({ reason: 'signed-out' })
  expect(await keeper.status('github')).toEqual({ token: false })
  await keeper.paste('github', 'ghp_1')
  expect(await keeper.ended('github', refused)).toBe(refused)
})

it('a sign-in that ends in a long publish is said as that, with what was placed', async () => {
  const { state, keeper, github, end, fetch } = setup()
  await keeper.keep('github', await github())
  const token = (await keeper.token('github'))!
  const { ask } = githubRequests({ token, fetch: keeper.lasting('github', fetch) })
  expect(await ask('/user')).toMatchObject({ login: 'ada' })
  end()
  state.now += 9 * HOUR
  // the second one finds no sign-in any more
  for (let time = 0; time < 2; time++)
    await expect(ask('/user')).rejects.toMatchObject({ reason: 'signed-out' })

  await keeper.keep('cloudflare', { access: 'cloudflare-access-9' })
  const placed = { account: ACCOUNT, name: 'bakery' }
  const refused = Object.assign(new PublishError('token'), { placed })
  expect(await keeper.ended('cloudflare', refused)).toMatchObject({ reason: 'signed-out', placed })
})

it('a sign-in too long for the keychain is kept without its access token', async () => {
  const { state, kept, keeper, github, renewals } = setup()
  state.length = 1_500
  const tokens = await github()
  await keeper.keep('github', tokens)
  expect(kept.get('github')!.length).toBeLessThan(200)
  expect(await keeper.token('github')).toBe(tokens.access)
  expect(renewals()).toBe(0)
})

it('signing out removes the sign-in, then tells the service', async () => {
  const { state, keeper, github, revoked, log } = setup()
  await keeper.keep('github', await github())
  await keeper.forget('github')
  expect(await keeper.status('github')).toEqual({ token: false })
  expect(revoked).toEqual(['github-refresh-1', 'github-access-1'])
  // a pasted token is the person's own: only forgotten
  await keeper.paste('github', 'ghp_1')
  const before = log.length
  await keeper.forget('github')
  expect(log).toHaveLength(before)
  await keeper.keep('github', await github())
  state.cut = true
  await keeper.forget('github')
  expect(await keeper.status('github')).toEqual({ token: false })
})

it('the repositories are those the app may write to, the accounts those the user picked', async () => {
  const { state, agree, keeper, github, asking, revoked } = setup()
  await keeper.keep('github', await github())
  state.installations = [
    [{ full_name: 'ada/site' }, { full_name: 'ada/old', archived: true }],
    [{ full_name: 'club/web' }, { full_name: 'club/read', permissions: { push: false } }],
  ]
  const names = (await keeper.choices('github')).map(({ name }) => name)
  expect(names).toEqual(['ada/site', 'club/web'])

  const { address, tokens } = await cloudflareSignIn(
    { ...asking(), client: CLIENTS.cloudflare },
    '',
    { ports: [0] },
  )
  await fetch(agree(address))
  state.accounts.push({ id: 'b'.repeat(32), name: 'Work' })
  // two accounts: neither is who signed in
  expect(await keeper.keep('cloudflare', await tokens)).toBe('')
  expect((await keeper.choices('cloudflare')).map(({ name }) => name)).toEqual(['Home', 'Work'])
  await keeper.forget('cloudflare')
  expect(revoked).toEqual(['cloudflare-refresh-2'])
})
