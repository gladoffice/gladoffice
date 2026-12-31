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
  press('go')
  await vi.waitFor(() => expect(main.asked).toHaveLength(1), LONG)
  main.fake.emit('publish-progress', { done: 1, total: 3 })
  flushSync()
  expect(part('progress')!.textContent).toContain('1 of 3')
  expect(part('cancel')).toBeTruthy()
  main.token = true
  finish({ account: ACCOUNT, name: 'bakery', address, files: 3, uploaded: 3 })
  await shown('address')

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

it('in the browser the row names the desktop app', async () => {
  await openEditor([], { kind: 'site' })
  ui.dialog = 'export'
  await vi.waitFor(() => expect(part('desktop')).toBeTruthy(), LONG)
  expect(document.querySelector('[data-command="export.publish"]')).toBeNull()
  // an app has no such row
  await openEditor([], { kind: 'app' })
  ui.dialog = 'export'
  await vi.waitFor(() => expect(document.querySelector('[data-export-format]')).toBeTruthy(), LONG)
  expect(part('desktop')).toBeNull()
}, 60_000)
