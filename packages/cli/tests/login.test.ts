// SPDX-License-Identifier: Apache-2.0
// docs/spec/publish-sign-in.md, 5. GitHub and Cloudflare are the core's own fakes.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { SIGN_IN_CLIENTS } from '@gladoffice/cloud-storage/sign-in-clients'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { GITHUB_TOKEN } from '../../cloud-storage/tests/fake-github'
import { fakeSignIn } from '../../cloud-storage/tests/fake-sign-in'
import { runCli } from '../src/cli'
import { signIns } from '../src/sign-ins'
import { run, tempDir } from './helpers'

const HOUR = 3_600_000
const realFetch = globalThis.fetch

let fake: ReturnType<typeof fakeSignIn>
let env: NodeJS.ProcessEnv
beforeEach(() => {
  fake = fakeSignIn({ start: Date.now() })
  vi.stubGlobal('fetch', fake.fetch)
  env = {
    ...process.env,
    GLADOFFICE_AUDIT_LOG: 'off',
    GLADOFFICE_CONFIG_DIR: tempDir(),
    GITHUB_TOKEN: '',
    CLOUDFLARE_API_TOKEN: '',
  }
  // GitHub's code asks for a pause of five seconds
  vi.spyOn(globalThis, 'setTimeout').mockImplementation(((work: () => void, ms = 0) =>
    realTimeout(work, ms === 5_000 ? 0 : ms)) as typeof setTimeout)
})
const realTimeout = globalThis.setTimeout
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const file = () => join(env.GLADOFFICE_CONFIG_DIR!, 'sign-in.json')
/** signs in hours ago: the clock of now is the computer's, as the lock file's is */
async function signedInAgo(hours: number) {
  const now = Date.now()
  fake.state.now = now - hours * HOUR
  const clock = vi.spyOn(Date, 'now').mockReturnValue(fake.state.now)
  await run(['login', 'github'], { env })
  clock.mockRestore()
  fake.state.now = now
}

it('login github prints the code and keeps the sign-in for the user alone', async () => {
  expect((await run(['login'], { env })).stdout).toBe(
    'GitHub: not signed in\nCloudflare: not signed in',
  )
  const done = await run(['login', 'github'], { env })
  expect(done.code, done.stderr).toBe(0)
  expect(done.stderr).toContain('https://github.com/login/device and enter the code WDJB-MJHT')
  expect(done.stdout).toContain('signed in with GitHub as ada')
  expect(done.stdout).toContain(file())
  expect(done.stdout + done.stderr).not.toMatch(/access-|refresh-/)
  if (process.platform !== 'win32') expect(statSync(file()).mode & 0o777).toBe(0o600)
  const status = (await run(['login', '--json'], { env })).json()
  expect(status.detail).toEqual({
    github: { source: 'sign-in', name: 'ada' },
    cloudflare: { source: null },
  })
  fake.state.says.push('access_denied')
  const denied = await run(['login', 'github', '--json'], { env })
  expect(denied.json().message).toContain('declined')
  expect((await run(['login', 'gitlab', '--json'], { env })).json().code).toBe('invalid_argument')
})

it('login cloudflare hears the browser’s answer', async () => {
  const out: string[] = []
  const code = runCli(['login', 'cloudflare'], {
    env,
    io: {
      stdout: (text) => out.push(text),
      stderr: (text) => {
        const [address] = /https:\S+/.exec(text) ?? []
        if (address) void realFetch(fake.agree(address))
      },
    },
  })
  expect(await code, out.join('\n')).toBe(0)
  expect(out.join('\n')).toContain('signed in with Cloudflare as Home')
})

it('an environment variable wins over the sign-in', async () => {
  await run(['login', 'github'], { env })
  const list = (more: NodeJS.ProcessEnv = {}) =>
    run(['content', 'list', 'ada/bakery', '--json'], { env: { ...env, ...more } })
  // the repository has no `.pages.yml`, which only who may read it is told
  expect((await list()).json().code).toBe('target_not_found')
  const asked = fake.github.bearers.length
  expect(asked).toBeGreaterThan(0)
  expect((await list({ GITHUB_TOKEN: 'wrong' })).json().message).toContain('GITHUB_TOKEN')
  expect((await list({ GITHUB_TOKEN })).json().code).toBe('target_not_found')
  const status = await run(['login'], { env: { ...env, GITHUB_TOKEN } })
  expect(status.stdout).toContain('GitHub: the token in GITHUB_TOKEN')

  // ended at GitHub: said, and removed
  fake.end()
  expect((await list()).json().message).toContain('has ended')
  const none = (await list()).json()
  expect(none.message).toContain('GITHUB_TOKEN')
  expect(none.suggestion).toContain('gladoffice login github')
})

it('two commands at once renew the token once', async () => {
  await signedInAgo(9)
  // each has its own memory, as two processes have
  const tokens = await Promise.all([1, 2, 3].map(() => signIns(env).token('github')))
  expect(new Set(tokens)).toEqual(new Set(['github-access-2']))
  expect(fake.forms.filter(({ grant_type }) => grant_type === 'refresh_token')).toHaveLength(1)
  expect(existsSync(join(env.GLADOFFICE_CONFIG_DIR!, 'sign-in.lock'))).toBe(false)
})

it('a build without a client says what to do instead', async () => {
  const { cloudflare } = SIGN_IN_CLIENTS
  Object.assign(SIGN_IN_CLIENTS, { cloudflare: '' })
  try {
    const answer = (await run(['login', 'cloudflare', '--json'], { env })).json()
    expect(answer.suggestion).toContain('CLOUDFLARE_API_TOKEN')
  } finally {
    Object.assign(SIGN_IN_CLIENTS, { cloudflare })
  }
})

it('logout removes the sign-in', async () => {
  await run(['login', 'github'], { env })
  const done = await run(['logout', 'github'], { env })
  expect(done.stdout).toBe('signed out of GitHub')
  expect(fake.revoked).toHaveLength(2)
  expect(readFileSync(file(), 'utf8')).toBe('{}')
  expect((await run(['logout', 'github'], { env })).stdout).toContain('not signed in')
  expect((await run(['logout', '--json'], { env })).json().code).toBe('missing_argument')
})
