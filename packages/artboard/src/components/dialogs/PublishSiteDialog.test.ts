// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/publish-site.md, 1 and 4. The main process is played by the fake preload.
import { fireEvent } from '@testing-library/svelte'
import { unzipSync } from 'fflate'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { fakeElectron, removeFakeElectron } from '../../../../platform/tests/fake-electron'
import { editor } from '../../store/editorStore.svelte'
import { createText } from '../../utils/factory'
import { closeEditor, openEditor, stubBrowser } from '../test-editor'
import { ui } from '../uiState.svelte'

beforeAll(stubBrowser)
afterEach(() => {
  closeEditor()
  removeFakeElectron()
})

const ACCOUNT = 'a'.repeat(32)
const address = 'https://bakery.home.workers.dev'
const LONG = { timeout: 20_000 }
const part = <T extends HTMLElement>(name: string) =>
  document.querySelector<T>(`dialog[open] [data-publish-${name}]`)
const shown = (name: string) => vi.waitFor(() => expect(part(name)).toBeTruthy(), LONG)

/** the main process: what it was asked to publish, and how it answers */
function desktop({ token = false } = {}) {
  const main = {
    token,
    session: false,
    asked: [] as { args: Record<string, unknown>; files: string[] }[],
    answer: (() => ({ account: ACCOUNT, name: 'bakery', address, files: 3, uploaded: 3 })) as (
      args: Record<string, unknown>,
    ) => unknown,
  }
  const fake = fakeElectron((command, args = {}, body) => {
    if (command === 'publish_status') return { token: main.token, session: main.session }
    if (command === 'publish_forget_token') return void (main.token = false)
    if (command !== 'publish_site') return undefined
    main.asked.push({ args, files: Object.keys(unzipSync(body!)) })
    return main.answer(args)
  })
  return Object.assign(main, { fake })
}

async function openPublish(publish?: { account: string; name: string }) {
  await openEditor([createText({ id: 'h', text: 'Bakery' })], { kind: 'site' })
  if (publish) editor.outside((doc) => void (doc.site = { publish: { cloudflare: publish } }))
  ui.dialog = 'export'
  await vi.waitFor(
    () => expect(document.querySelector('[data-command="export.publish"]')).toBeTruthy(),
    LONG,
  )
  document.querySelector<HTMLButtonElement>('[data-command="export.publish"]')!.click()
  await shown('name')
  await vi.waitFor(() => expect(part('token') || part('forget')).toBeTruthy(), LONG)
}
const type = (name: string, value: string) =>
  fireEvent.input(part<HTMLInputElement>(name)!, { target: { value } })
const press = (name: string) => flushSync(() => part<HTMLButtonElement>(name)!.click())

it('the desktop app publishes a website, and the document keeps its place', async () => {
  const main = desktop()
  await openPublish()
  const steps = editor.past.length
  expect(part<HTMLButtonElement>('go')!.disabled).toBe(true)
  expect(part<HTMLInputElement>('token')!.type).toBe('password')
  await type('name', 'bakery')
  await type('token', ' cf-token ')
  let finish = (_: unknown) => {}
  main.answer = () => new Promise((resolve) => (finish = resolve))
  // one region that is there from the start, so its words are read
  const said = part('said')!
  expect([said.role, said.textContent!.trim()]).toEqual(['status', ''])
  press('go')
  expect(said.textContent).toContain('Preparing the files')
  await vi.waitFor(() => expect(main.asked).toHaveLength(1), LONG)
  main.fake.emit('publish-progress', { done: 1, total: 3 })
  flushSync()
  expect(part('progress')!.textContent).toContain('1 of 3')
  expect(said.textContent!.trim()).toBe('Publishing…')
  expect(part('cancel')).toBeTruthy()
  main.token = true
  finish({ account: ACCOUNT, name: 'bakery', address, files: 3, uploaded: 3 })
  await shown('address')
  expect(part('said')).toBe(said)
  expect(said.textContent!.trim()).toBe('Your website is online.')

  expect(main.asked[0]!.args).toEqual({ name: 'bakery', token: 'cf-token' })
  expect(main.asked[0]!.files).toContain('index.html')
  expect(part('address')!.textContent).toBe(address)
  expect(part<HTMLAnchorElement>('open')).toMatchObject({
    href: `${address}/`,
    target: '_blank',
    rel: 'noopener noreferrer',
  })
  expect(editor.doc.site).toEqual({
    publish: { cloudflare: { account: ACCOUNT, name: 'bakery', address } },
  })
  expect(editor.past.length).toBe(steps)
  expect(JSON.stringify(editor.doc)).not.toContain('cf-token')
}, 60_000)

it('a kept token asks for none, and Forget token brings the field back', async () => {
  const main = desktop({ token: true })
  const own = { account: ACCOUNT, name: 'bakery' }
  await openPublish(own)
  expect(part('token')).toBeNull()
  expect(part<HTMLInputElement>('name')!.value).toBe('bakery')
  press('go')
  await shown('address')
  expect(main.asked[0]!.args).toEqual({ name: 'bakery', published: own })
  press('forget')
  await vi.waitFor(() => expect(part('forget')).toBeNull())
  ui.dialog = null
  flushSync()
  ui.dialog = 'publish-site'
  await shown('token')
}, 60_000)

it('a token that could not be removed is said as that', async () => {
  const main = desktop({ token: true })
  const { answer } = main.fake
  main.fake.answer = (command, args, body) => {
    if (command === 'publish_forget_token') throw new Error('locked')
    return answer(command, args, body)
  }
  await openPublish()
  press('forget')
  await shown('failure')
  expect(part('failure')!.textContent).toBe('The token could not be removed: locked')
  expect(part('forget')).toBeTruthy()
}, 60_000)

it('a failure is said and the fields stay', async () => {
  const main = desktop({ token: true })
  await openPublish()
  await type('name', 'My Bakery')
  press('go')
  await shown('failure')
  expect(main.asked).toEqual([])

  await type('name', 'bakery')
  const refuse = async (answer: object, said: string) => {
    main.answer = () => answer
    press('go')
    await vi.waitFor(() => expect(part('failure')?.textContent).toContain(said), LONG)
    expect(part<HTMLInputElement>('name')!.value).toBe('bakery')
  }
  await refuse({ failed: 'taken' }, 'already has a Worker')
  expect(editor.doc.site?.publish).toBeUndefined()
  await refuse({ failed: 'refused', detail: 'Cloudflare’s words' }, 'Cloudflare’s words')
  // the kept token does not do: another can be typed
  expect(part('token')).toBeNull()
  await refuse({ failed: 'permission' }, 'lacks a permission')
  expect(part('token')).toBeTruthy()
  await type('token', 'other')
  // another failure does not bring the refused token back
  for (let time = 0; time < 2; time++) await refuse({ failed: 'taken' }, 'already has a Worker')
  expect(main.asked.at(-1)!.args).toEqual({ name: 'bakery', token: 'other' })
  // cut off after the Worker may exist: it is this document's
  const own = { account: ACCOUNT, name: 'bakery' }
  await refuse({ failed: 'offline', placed: own }, 'could not be reached')
  expect(editor.doc.site?.publish).toEqual({ cloudflare: own })
}, 60_000)

// docs/spec/publish-sign-in.md, 2
const OFFERED = 'dialog[open] [data-sign-in="offered"]'
const offered = () =>
  vi.waitFor(() => expect(document.querySelector(OFFERED)).toBeTruthy(), LONG).then(() => {})
const pressSign = (name: string) =>
  flushSync(() => document.querySelector<HTMLElement>(`dialog[open] [data-sign-${name}]`)!.click())

/** a main process where a person can sign in, to two accounts */
function withSignIn() {
  const main = desktop()
  const answer = main.fake.answer
  const accounts = [
    { id: ACCOUNT, name: 'Home' },
    { id: 'b'.repeat(32), name: 'Work' },
  ]
  let as: string | undefined
  const seen = { lists: 0, end: undefined as Promise<object> | undefined }
  main.fake.answer = async (command, args, body) => {
    if (command === 'publish_forget_token') as = undefined
    if (command === 'publish_status')
      return {
        token: as !== undefined,
        session: false,
        signIn: true,
        ...(as !== undefined && { as }),
      }
    if (command === 'sign_in_start') return { address: 'https://dash.cloudflare.com/oauth2/auth' }
    if (command === 'sign_in_end') return (await seen.end) ?? { as: (as = '') }
    if (command === 'sign_in_choices') return (seen.lists++, accounts)
    return answer(command, args, body)
  }
  return Object.assign(main, { seen })
}

it('a sign-in takes the token’s place, and several accounts are one choice', async () => {
  const main = withSignIn()
  await openEditor([createText({ id: 'h', text: 'Bakery' })], { kind: 'site' })
  const other = { account: 'b'.repeat(32), name: 'bakery' }
  editor.outside((doc) => void (doc.site = { publish: { cloudflare: other } }))
  ui.dialog = 'publish-site'
  await offered()
  expect(part('token')).toBeNull()
  expect(part<HTMLButtonElement>('go')!.disabled).toBe(true)
  pressSign('in="offered"')
  await shown('account')
  expect(main.seen.lists).toBe(1)
  // the one the document was published to
  expect(part('account')!.textContent).toContain('Work')
  expect(part('forget')).toBeNull()
  press('go')
  await shown('address')
  expect(main.asked[0]!.args).toEqual({ name: 'bakery', published: other, account: other.account })
}, 60_000)

it('Sign out takes the accounts along, and a token out of sight is not used', async () => {
  const main = withSignIn()
  await openEditor([createText({ id: 'h', text: 'Bakery' })], { kind: 'site' })
  ui.dialog = 'publish-site'
  await offered()
  const go = () => part<HTMLButtonElement>('go')!
  pressSign('in-token')
  await type('token', 'cf-token')
  expect(go().disabled).toBe(false)
  // the browser is open: the field is out of sight
  let end = (_: object) => {}
  main.seen.end = new Promise((resolve) => (end = resolve))
  pressSign('in="offered"')
  await vi.waitFor(() =>
    expect(document.querySelector('dialog[open] [data-sign-in="waiting"]')).toBeTruthy(),
  )
  expect(go().disabled).toBe(true)
  end({ failed: 'cancelled' })
  await offered()
  expect(part('token')).toBeNull()
  expect(go().disabled).toBe(true)

  main.seen.end = undefined
  pressSign('in="offered"')
  await shown('account')
  // none of the two is chosen
  expect(go().disabled).toBe(true)
  pressSign('out')
  await offered()
  expect(part('account')).toBeNull()
  pressSign('in-token')
  await type('token', 'cf-token')
  await type('name', 'bakery')
  press('go')
  await shown('address')
  expect(main.asked[0]!.args).toEqual({ name: 'bakery', token: 'cf-token' })
}, 60_000)

it('only a website has the row', async () => {
  await openEditor([], { kind: 'app' })
  ui.dialog = 'export'
  await vi.waitFor(() => expect(document.querySelector('[data-export-format]')).toBeTruthy(), LONG)
  expect(document.querySelector('[data-command="export.publish"]')).toBeNull()
}, 60_000)
