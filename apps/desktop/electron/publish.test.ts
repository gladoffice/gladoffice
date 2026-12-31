// SPDX-License-Identifier: Apache-2.0
// docs/spec/publish-site.md, 3 and 7. Cloudflare and GitHub are the core's own fakes.
import { zipSync } from 'fflate'
import { expect, it, vi } from 'vitest'
import {
  ACCOUNT,
  fakeCloudflare,
  TOKEN,
} from '../../../packages/cloud-storage/tests/fake-cloudflare'
import { fakeGithub, GITHUB_TOKEN } from '../../../packages/cloud-storage/tests/fake-github'
import { Publisher } from './publish'

const zip = (text = 'Bakery') => zipSync({ 'index.html': new TextEncoder().encode(text) })
const own = { account: ACCOUNT, name: 'bakery' }

function setup({
  keychain = true,
  fetch,
}: { keychain?: boolean; fetch?: typeof globalThis.fetch } = {}) {
  const cloud = fakeCloudflare()
  const state = { noNetwork: false, agree: true }
  const entries = new Map<string, string>()
  const missing = () => Promise.reject(new Error('The system keychain is unavailable or locked.'))
  const addon = {
    keychain_get: async (name: string) => (keychain ? (entries.get(name) ?? null) : missing()),
    keychain_set: async (name: string, secret: string) =>
      keychain ? void entries.set(name, secret) : missing(),
    keychain_delete: async (name: string) => (keychain ? void entries.delete(name) : missing()),
  }
  const confirm = vi.fn(async (_text: { message: string }) => state.agree)
  const progress = vi.fn()
  const publisher = new Publisher({
    addon,
    clients: { github: '', cloudflare: '' },
    fetch: fetch ?? cloud.fetch,
    noNetwork: () => state.noNetwork,
    confirm,
    progress,
    language: () => 'en-US',
    wait: async () => {},
  })
  return { cloud, state, entries, confirm, progress, publisher }
}

it('nothing is sent before the person agrees in the native dialog', async () => {
  const { cloud, state, confirm, progress, publisher } = setup()
  let asked = 0
  confirm.mockImplementation(async () => {
    expect(cloud.log).toHaveLength(asked)
    expect(publisher.requesting).toBe(false)
    return state.agree
  })
  state.agree = false
  expect(await publisher.publish('bakery', TOKEN, null, zip())).toEqual({ failed: 'cancelled' })
  expect(cloud.log).toEqual([])
  expect(confirm.mock.calls[0]![0].message).toContain('bakery')
  expect(confirm.mock.calls[0]![0].message).not.toContain('takes the place')
  expect(await publisher.status()).toEqual({ token: false, session: false })

  state.agree = true
  expect(await publisher.publish('bakery', TOKEN, null, zip())).toMatchObject({
    ...own,
    address: 'https://bakery.bakery.workers.dev',
  })
  expect(progress).toHaveBeenLastCalledWith({ done: 1, total: 1 })
  // each publish asks, and one that replaces the site says so
  asked = cloud.log.length
  await publisher.publish('bakery', null, own, zip('New'))
  expect(confirm).toHaveBeenCalledTimes(3)
  expect(confirm.mock.calls[2]![0].message).toContain('takes the place')
  expect(cloud.visit('bakery', '/index.html')!.text).toBe('New')
  expect(publisher.requesting).toBe(false)
})

it('the token is kept once it is accepted, and never comes back to the page', async () => {
  const { entries, publisher } = setup()
  const { publish_site, publish_status, publish_forget_token } = publisher.commands()
  const answers = [
    await publish_site('bakery', ` ${TOKEN}\n`, null, null, zip()),
    await publish_status(),
  ]
  expect(entries.get('cloudflare-token')).toBe(TOKEN)
  expect(answers[1]).toEqual({ token: true, session: false })
  expect(JSON.stringify(answers)).not.toContain(TOKEN)
  expect(await publish_site('bakery', null, own, null, zip('2'))).toMatchObject({ uploaded: 1 })
  await publish_forget_token()
  expect(entries.size).toBe(0)
  expect(await publish_site('bakery', null, own, null, zip())).toEqual({ failed: 'token' })
})

it('without a keychain the token lasts until the app closes', async () => {
  const { publisher } = setup({ keychain: false })
  expect(await publisher.status()).toEqual({ token: false, session: false })
  await publisher.publish('bakery', TOKEN, null, zip())
  expect(await publisher.status()).toEqual({ token: true, session: true })
  expect(await publisher.publish('bakery', null, own, zip('2'))).toMatchObject({ uploaded: 1 })
  await publisher.forget().catch(() => {})
  expect(await publisher.status()).toEqual({ token: false, session: false })
})

it('a token Cloudflare refuses is not kept', async () => {
  const { entries, publisher } = setup()
  expect(await publisher.publish('bakery', 'wrong', null, zip())).toEqual({ failed: 'token' })
  expect(entries.size).toBe(0)
})

it('a publish that was cut off tells the page which Worker is the document’s', async () => {
  const { cloud, publisher } = setup()
  cloud.fail(/^PUT/, 'cut')
  expect(await publisher.publish('bakery', TOKEN, null, zip())).toEqual({
    failed: 'offline',
    placed: own,
  })
})

it('Work fully offline sends nothing', async () => {
  const { cloud, state, confirm, publisher } = setup()
  state.noNetwork = true
  expect(await publisher.publish('bakery', TOKEN, null, zip())).toEqual({ failed: 'offline' })
  expect(confirm).not.toHaveBeenCalled()
  // turned on while the dialog was open
  state.noNetwork = false
  confirm.mockImplementation(async () => (state.noNetwork = true))
  expect(await publisher.publish('bakery', TOKEN, null, zip())).toEqual({ failed: 'offline' })
  expect(cloud.log).toEqual([])
})

it('one publish at a time, and Cancel ends it', async () => {
  const { cloud, confirm, publisher } = setup()
  let agree = (_: boolean) => {}
  confirm.mockImplementation(() => new Promise((resolve) => (agree = resolve)))
  const first = publisher.publish('bakery', TOKEN, null, zip())
  await vi.waitFor(() => expect(confirm).toHaveBeenCalled())
  await expect(publisher.publish('bakery', TOKEN, null, zip())).rejects.toThrow('Refused')
  publisher.cancel()
  agree(true)
  expect(await first).toEqual({ failed: 'cancelled' })
  expect(cloud.log).toEqual([])
})

it('a commit to GitHub is agreed to in the same dialog, with a token of its own', async () => {
  const github = fakeGithub('ada/bakery', { 'README.md': '' })
  const { state, entries, confirm, progress, publisher } = setup({ fetch: github.fetch })
  const commands = publisher.commands()
  const site = { repository: 'ada/bakery' }
  const publish = (token: string | null) => commands.publish_github(site, 'doc-1', token, zip())
  state.agree = false
  expect(await publish(GITHUB_TOKEN)).toEqual({ failed: 'cancelled' })
  expect(confirm.mock.calls[0]![0].message).toContain('ada/bakery')
  expect(github.log).toEqual([])

  state.agree = true
  const done = await publish(GITHUB_TOKEN)
  expect(done).toMatchObject({ site: { ...site, branch: 'main' }, worker: 'bakery' })
  expect(JSON.stringify(done)).not.toContain(GITHUB_TOKEN)
  expect(progress).toHaveBeenLastCalledWith({ done: 3, total: 3 })
  expect([...entries]).toEqual([['github-token', GITHUB_TOKEN]])
  expect(await commands.publish_github_status()).toEqual({ token: true, session: false })
  expect(await commands.publish_status()).toEqual({ token: false, session: false })
  expect(await publish(null)).toMatchObject({ uploaded: 0 })
  await publisher.forgetAll()
  expect(entries.size).toBe(0)
  expect(await publish(null)).toEqual({ failed: 'token' })
  expect(await commands.publish_github({ repository: 'ada/bakery\nx' }, 'd', null, zip())).toEqual({
    failed: 'name',
  })
})
