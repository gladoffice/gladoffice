// SPDX-License-Identifier: Apache-2.0
// docs/spec/publish-sign-in.md, 4. GitHub and Cloudflare are the core's own fakes, and the session's guard
// is set as main.ts sets it.
import { zipSync } from 'fflate'
import { expect, it, vi } from 'vitest'
import { ACCOUNT } from '../../../packages/cloud-storage/tests/fake-cloudflare'
import { CLIENTS, fakeSignIn } from '../../../packages/cloud-storage/tests/fake-sign-in'
import { checkCall } from './commands'
import { ContentEditor } from './content'
import { publishMayReach, signInMayReach } from './policy'
import { Publisher } from './publish'

const HOUR = 3_600_000
const zip = (text = 'Bakery') => zipSync({ 'index.html': new TextEncoder().encode(text) })

function setup({ keychain = true } = {}) {
  const fake = fakeSignIn()
  const state = { noNetwork: false }
  const entries = new Map<string, string>()
  const missing = () => Promise.reject(new Error('The system keychain is unavailable or locked.'))
  const blocked: string[] = []
  const answers: unknown[] = []
  const shared = {
    noNetwork: () => state.noNetwork,
    confirm: vi.fn(async (_text: { message: string }) => true),
    language: () => 'en-US',
    wait: () => new Promise<void>((resolve) => setImmediate(resolve)),
    fetch: (async (url: string, init: RequestInit = {}) => {
      const request = { url, method: init.method ?? 'GET' }
      const { signIns } = publisher
      if (publishMayReach(request, publisher, content) || signInMayReach(request, signIns))
        return fake.fetch(url, init)
      blocked.push(url)
      throw new TypeError('blocked')
    }) as typeof fetch,
  }
  const open = vi.fn(async (_address: string) => {})
  const publisher: Publisher = new Publisher({
    ...shared,
    open,
    clients: CLIENTS,
    ports: [0],
    now: () => fake.state.now,
    progress: () => {},
    addon: {
      keychain_get: async (name) => (keychain ? (entries.get(name) ?? null) : missing()),
      keychain_set: async (name, secret) => (keychain ? void entries.set(name, secret) : missing()),
      keychain_delete: async (name) => (keychain ? void entries.delete(name) : missing()),
    },
  })
  const content: ContentEditor = new ContentEditor({ ...shared, tokens: publisher.signIns.keeper })
  const commands = { ...publisher.commands(), ...content.commands() }
  /** a call as the page makes it */
  async function call(command: string, args?: object, body?: Uint8Array) {
    const serve = commands[command as 'sign_in_end'] as (...args: unknown[]) => unknown
    const answer = await serve(...checkCall(command, args, body))
    answers.push(answer)
    return answer
  }
  async function signIn(service: 'github' | 'cloudflare') {
    const step = (await call('sign_in_start', { service, done: 'Done' })) as { address: string }
    if (service === 'cloudflare') await fetch(fake.agree(step.address))
    return call('sign_in_end')
  }
  return { ...fake, app: state, entries, blocked, answers, shared, open, publisher, call, signIn }
}

it('the page gets the code and the name, never a token', async () => {
  const { state, entries, blocked, answers, call, publisher } = setup()
  state.says.push('authorization_pending', 'authorization_pending')
  expect(await call('publish_github_status')).toEqual({
    token: false,
    session: false,
    signIn: true,
  })
  expect(await call('sign_in_start', { service: 'github', done: 'Done' })).toEqual({
    address: 'https://github.com/login/device',
    code: 'WDJB-MJHT',
  })
  expect(await call('sign_in_end')).toEqual({ as: 'ada' })
  expect(await call('publish_github_status')).toEqual({
    token: true,
    session: false,
    signIn: true,
    as: 'ada',
  })
  expect(await call('sign_in_choices', { service: 'github' })).toEqual([
    { id: 'ada/bakery', name: 'ada/bakery' },
  ])
  expect([...entries.keys()]).toEqual(['github-token'])
  expect(JSON.stringify(answers)).not.toMatch(/access|refresh|device-1/)
  expect(blocked).toEqual([])
  expect(publisher.signIns.requesting).toBe(false)
  expect(() => checkCall('sign_in_start', { service: 'google', done: '' }, undefined)).toThrow()
})

it('Cloudflare’s sign-in opens the browser and hears its answer on this computer', async () => {
  const { open, call, signIn, agree } = setup()
  expect(await signIn('cloudflare')).toEqual({ as: 'Home' })
  expect(open).toHaveBeenCalledOnce()
  expect(open.mock.calls[0]![0]).toMatch(/^https:\/\/dash\.cloudflare\.com\/oauth2\/auth\?/)
  const step = await call('sign_in_start', { service: 'cloudflare', done: '' })
  await fetch(agree((step as { address: string }).address, { error: 'access_denied' }))
  expect(await call('sign_in_end')).toEqual({ failed: 'denied' })
})

it('a new sign-in ends the one before, and Cancel ends the wait', async () => {
  const { open, call, publisher } = setup()
  const start = () => call('sign_in_start', { service: 'cloudflare', done: '' })
  await start()
  const first = call('sign_in_end')
  await start()
  expect(await first).toEqual({ failed: 'cancelled' })
  const second = call('sign_in_end')
  await call('sign_in_cancel')
  expect(await second).toEqual({ failed: 'cancelled' })
  expect(await call('sign_in_end')).toEqual({ failed: 'cancelled' })
  await start()
  const third = call('sign_in_end')
  // the page is loaded anew, or the window closed
  publisher.cancel()
  expect(await third).toEqual({ failed: 'cancelled' })
  expect(open).toHaveBeenCalledTimes(3)
})

/** answers to addresses that end so wait until `open` */
function gate(state: ReturnType<typeof fakeSignIn>['state'], end: string) {
  let open = () => {}
  const opened = new Promise<void>((resolve) => (open = resolve))
  const reached = vi.fn()
  state.before = (address) => {
    if (!address.endsWith(end)) return
    reached()
    return opened
  }
  return { open, reached: () => vi.waitFor(() => expect(reached).toHaveBeenCalled()) }
}

it('a sign-in cancelled while its name is asked for is not kept', async () => {
  const { state, entries, call } = setup()
  const name = gate(state, '/user')
  await call('sign_in_start', { service: 'github', done: '' })
  const end = call('sign_in_end')
  await name.reached()
  await call('sign_in_cancel')
  name.open()
  expect(await end).toEqual({ failed: 'cancelled' })
  expect([...entries]).toEqual([])
})

it('the app closes once a renewal is kept, and does not wait for ever', async () => {
  const { state, entries, call, signIn, publisher } = setup()
  await signIn('github')
  expect(publisher.signIns.writing()).toBeUndefined()
  state.now += 9 * HOUR
  const first = gate(state, '/access_token')
  const list = call('sign_in_choices', { service: 'github' })
  await first.reached()
  const written = publisher.signIns.writing()
  expect(written).toBeDefined()
  first.open()
  await written
  expect(entries.get('github-token')).toContain('github-access-2')
  await list
  expect(publisher.signIns.writing()).toBeUndefined()

  state.now += 9 * HOUR
  const second = gate(state, '/access_token')
  const late = call('sign_in_choices', { service: 'github' })
  await second.reached()
  await publisher.signIns.writing(5)
  expect(entries.get('github-token')).toContain('github-access-2')
  second.open()
  await late
})

it('Work fully offline signs nobody in', async () => {
  const { app, log, open, call, signIn } = setup()
  app.noNetwork = true
  for (const service of ['github', 'cloudflare'])
    expect(await call('sign_in_start', { service, done: '' })).toEqual({ failed: 'offline' })
  expect(await call('sign_in_choices', { service: 'github' })).toEqual({ failed: 'offline' })
  expect(log).toEqual([])
  expect(open).not.toHaveBeenCalled()
  app.noNetwork = false
  await signIn('github')
  app.noNetwork = true
  const before = log.length
  await call('publish_github_forget_token')
  expect(log).toHaveLength(before)
  expect(await call('publish_github_status')).toMatchObject({ token: false })
})

it('without a keychain the sign-in lasts until the app closes', async () => {
  const { call, signIn } = setup({ keychain: false })
  await signIn('github')
  expect(await call('publish_github_status')).toMatchObject({ session: true, as: 'ada' })
  await call('publish_github_forget_token')
  expect(await call('publish_github_status')).toMatchObject({ token: false, session: false })
})

it('two windows that publish at once renew the token once', async () => {
  const { state, forms, call, signIn } = setup()
  await signIn('github')
  state.now += 9 * HOUR
  const lists = await Promise.all(
    ['github', 'github'].map((service) => call('sign_in_choices', { service })),
  )
  expect(lists).toEqual(Array(2).fill([{ id: 'ada/bakery', name: 'ada/bakery' }]))
  expect(forms.filter(({ grant_type }) => grant_type === 'refresh_token')).toHaveLength(1)
})

it('a publish and an open website use the sign-in, after the native question', async () => {
  const { state, log, blocked, shared, call, signIn, end } = setup()
  await signIn('github')
  await signIn('cloudflare')
  state.now += 9 * HOUR
  const before = log.length
  shared.confirm.mockImplementation(async () => {
    expect(log).toHaveLength(before)
    return true
  })
  const site = { name: 'bakery', account: ACCOUNT }
  expect(await call('publish_site', site, zip())).toMatchObject({ account: ACCOUNT })
  shared.confirm.mockImplementation(async () => true)
  const github = { site: { repository: 'ada/bakery' }, document: 'doc-1' }
  expect(await call('publish_github', github, zip())).toMatchObject({ worker: 'bakery' })

  const opened = (await call('content_open', { repository: 'ada/bakery' })) as { id: number }
  expect(opened).toMatchObject({ repository: 'ada/bakery' })
  state.now += 9 * HOUR
  expect(await call('content_files', { id: opened.id })).toContainEqual([
    'public/index.html',
    expect.any(String),
  ])
  expect(blocked).toEqual([])
  // ended in GitHub's settings
  end()
  expect(await call('content_files', { id: opened.id })).toEqual({ failed: 'signed-out' })
  expect(await call('publish_site', site, zip())).toEqual({ failed: 'signed-out' })
  expect(await call('publish_status')).toMatchObject({ token: false })
})
