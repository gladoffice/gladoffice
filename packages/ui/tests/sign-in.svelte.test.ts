// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/publish-sign-in.md, 2. The main process is played by the fake preload.
import type { PublishStatus } from '@gladoffice/platform/publish-site'
import { createRawSnippet, flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { fakeElectron, removeFakeElectron } from '../../platform/tests/fake-electron'
import RepositoryChoice from '../src/svelte/RepositoryChoice.svelte'
import SignIn from '../src/svelte/SignIn.svelte'

let host: ReturnType<typeof mount> | undefined
afterEach(async () => {
  if (host) await unmount(host)
  host = undefined
  document.body.replaceChildren()
  removeFakeElectron()
})

const find = <E extends HTMLElement>(name: string) => document.querySelector<E>(`[data-${name}]`)
const shown = (name: string) => vi.waitFor(() => expect(find(name)).toBeTruthy())
const press = (name: string) => flushSync(() => find(name)!.click())

function setup(status: PublishStatus) {
  const state = $state({ status, asks: true })
  let end = (_: unknown) => {}
  const asked: string[] = []
  const step = { address: 'https://github.com/login/device', code: 'WDJB-MJHT' }
  const answers: Record<string, unknown> = { sign_in_start: step }
  fakeElectron((command) => {
    asked.push(command)
    if (command === 'sign_in_cancel') end({ failed: 'cancelled' })
    if (command !== 'sign_in_end') return answers[command]
    return new Promise((resolve) => (end = resolve))
  })
  host = mount(SignIn, {
    target: document.body,
    props: {
      service: 'github',
      lang: 'en',
      get status() {
        return state.status
      },
      get asks() {
        return state.asks
      },
      onchange: () => void (state.status = { ...state.status, token: true, as: 'ada' }),
      onsignout: async () => void (state.status = { token: false, session: false, signIn: true }),
      children: createRawSnippet(() => ({ render: () => '<input data-field>' })),
    },
  })
  flushSync()
  return { asked, answers, end: (answer: unknown) => end(answer) }
}

it('a build without a client shows the token field alone', () => {
  setup({ token: false, session: false })
  expect(find('field')).toBeTruthy()
  expect(document.querySelector('button')).toBeNull()
})

it('the code is shown large with Copy and the way to GitHub, then who is signed in', async () => {
  const { end } = setup({ token: false, session: false, signIn: true })
  expect(find('field')).toBeNull()
  press('sign-in-token')
  expect(find('field')).toBeTruthy()
  // one region that is there from the start, so its words are read
  const said = document.querySelector('[role="status"]')!
  expect(said.textContent!.trim()).toBe('')
  press('sign-in="offered"')
  await shown('sign-in-code')
  expect(said.textContent).toContain('WDJB-MJHT')
  expect(find('sign-in-code')!.textContent).toBe('WDJB-MJHT')
  // a screen reader finds the words once
  expect(find('sign-in-code')!.ariaHidden).toBe('true')
  expect(find('sign-in-copy')).toBeTruthy()
  const open = find<HTMLAnchorElement>('sign-in-open')!
  expect([open.href, open.target]).toEqual(['https://github.com/login/device', '_blank'])
  end({ as: 'ada' })
  await shown('sign-out')
  expect(find('sign-in-name')!.textContent).toBe('Signed in as ada')
  expect(said.isConnected && said.textContent!.trim()).toBe('Signed in as ada')
  press('sign-out')
  await shown('sign-in="offered"')
})

it('a failure is said and the button is there again', async () => {
  const { asked, answers, end } = setup({ token: false, session: false, signIn: true })
  press('sign-in="offered"')
  await shown('sign-in-code')
  end({ failed: 'expired' })
  await shown('sign-in-failure')
  expect(find('sign-in-failure')!.textContent).toContain('ran out')
  press('sign-in="offered"')
  await shown('sign-in-cancel')
  press('sign-in-cancel')
  await shown('sign-in="offered"')
  // the person ended it: nothing to say
  expect(find('sign-in-failure')).toBeNull()
  answers.sign_in_start = { failed: 'port' }
  press('sign-in="offered"')
  await shown('sign-in-failure')
  expect(find('sign-in-failure')!.textContent).toContain('Another program')
  // the dialog is closed while the browser is open
  answers.sign_in_start = { address: 'https://dash.cloudflare.com/' }
  press('sign-in="offered"')
  await shown('sign-in-cancel')
  asked.length = 0
  await unmount(host!)
  host = undefined
  expect(asked).toEqual(['sign_in_cancel'])
})

it('a repository made meanwhile is chosen when the window gets the focus', async () => {
  const props = $state({
    repository: '',
    name: 'my site',
    lang: 'en',
    disabled: false,
    onend: vi.fn(),
  })
  const repositories = (...names: string[]) => names.map((name) => ({ id: name, name }))
  let answer: unknown = repositories()
  fakeElectron(() => answer)
  host = mount(RepositoryChoice, {
    target: document.body,
    props: {
      get repository() {
        return props.repository
      },
      set repository(value) {
        props.repository = value
      },
      name: props.name,
      lang: props.lang,
      get disabled() {
        return props.disabled
      },
      onend: props.onend,
    },
  })
  await vi.waitFor(() =>
    expect(document.body.textContent).toContain('may not use a repository yet'),
  )
  expect(find<HTMLAnchorElement>('repository-new')!.href).toBe(
    'https://github.com/new?name=my+site&visibility=private',
  )
  expect(find<HTMLAnchorElement>('repository-allow')!.href).toBe(
    'https://github.com/apps/gladoffice/installations/new',
  )
  const back = () => window.dispatchEvent(new Event('focus'))
  answer = repositories('ada/one')
  back()
  await vi.waitFor(() => expect(props.repository).toBe('ada/one'))
  answer = repositories('ada/new', 'ada/one')
  back()
  await vi.waitFor(() => expect(props.repository).toBe('ada/new'))
  // a publish runs: its place stays, also when the list was asked for just before
  let give = (_: unknown) => {}
  answer = new Promise((resolve) => (give = resolve))
  back()
  props.disabled = true
  flushSync()
  give(repositories('ada/late', 'ada/new', 'ada/one'))
  answer = repositories('ada/late', 'ada/new', 'ada/one')
  await new Promise((resolve) => setTimeout(resolve))
  back()
  await new Promise((resolve) => setTimeout(resolve))
  expect(props.repository).toBe('ada/new')
  props.disabled = false
  flushSync()
  await vi.waitFor(() => expect(props.repository).toBe('ada/late'))
  answer = { failed: 'signed-out' }
  back()
  await shown('repository-failure')
  expect(props.onend).toHaveBeenCalledOnce()
  expect(props.repository).toBe('ada/late')
})
