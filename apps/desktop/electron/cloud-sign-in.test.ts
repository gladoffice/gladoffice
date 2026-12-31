// SPDX-License-Identifier: Apache-2.0
// Google's sign-in in the system's browser (docs/spec/cloud-storage.md, 7). The browser is played;
// the app listens on 127.0.0.1 only, on a port the system chooses.
import { request } from 'node:http'
import { afterEach, expect, it, vi } from 'vitest'
import { CloudSignIn, type SignInAsked } from './cloud-sign-in'

const asked = (wish = 'sign-in', challenge = 'challenge'): SignInAsked => [
  'desk',
  challenge,
  wish,
  'You can close this window.',
]
let signIn: CloudSignIn | undefined
afterEach(() => ['challenge', 'another'].forEach((one) => signIn?.cancel(one)))

function begin(wish?: string, patience?: number) {
  const open = vi.fn(async (_address: string) => {})
  signIn = new CloudSignIn(open, patience)
  const answer = signIn.start(...asked(wish))
  const page = async (at = 0) => {
    await vi.waitFor(() => expect(open.mock.calls.length).toBeGreaterThan(at))
    return new URL(open.mock.calls[at]![0])
  }
  return { open, answer, page, signIn }
}

/** the browser comes back from Google's page */
function comeBack(
  google: URL,
  said: Record<string, string>,
  { path = '', host = '', method = 'GET' } = {},
) {
  const back = new URL(google.searchParams.get('redirect_uri')! + path)
  const state = google.searchParams.get('state')!
  back.search = String(new URLSearchParams({ state, ...said }))
  return new Promise<{ status?: number | undefined; text: string; type?: string | undefined }>(
    (resolve, reject) => {
      const sent = request(back, { method, ...(host ? { headers: { host } } : {}) }, (response) => {
        let text = ''
        response.setEncoding('utf8')
        response.on('data', (part: string) => (text += part))
        response.on('end', () =>
          resolve({ status: response.statusCode, text, type: response.headers['content-type'] }),
        )
      })
      sent.on('error', reject)
      sent.end()
    },
  )
}

it('the browser opens Google’s page and its code comes back to this computer', async () => {
  const { answer, page } = begin()
  const google = await page()
  expect(google.origin + google.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth')
  const { state, redirect_uri, ...rest } = Object.fromEntries(google.searchParams)
  expect(rest).toEqual({
    client_id: 'desk',
    response_type: 'code',
    access_type: 'offline',
    scope: 'https://www.googleapis.com/auth/drive.file',
    code_challenge: 'challenge',
    code_challenge_method: 'S256',
  })
  expect(state).toMatch(/^[\w-]{36}$/)
  expect(redirect_uri).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/)
  const seen = await comeBack(google, { code: 'c1' })
  expect(seen).toEqual({
    status: 200,
    text: 'You can close this window.',
    type: 'text/plain; charset=utf-8',
  })
  expect(await answer).toEqual({ code: 'c1', redirect: redirect_uri, ids: [] })
  // one answer, then nobody listens
  await vi.waitFor(() => expect(comeBack(google, { code: 'c2' })).rejects.toThrow())
})

it('Google’s picker opens for files and for one folder, and says what was picked', async () => {
  const files = begin('open')
  let google = await files.page()
  expect(google.searchParams.get('trigger_onepick')).toBe('true')
  expect(google.searchParams.get('allow_multiple')).toBe('true')
  await comeBack(google, { code: 'c1', picked_file_ids: 'f1,f2' })
  expect((await files.answer).ids).toEqual(['f1', 'f2'])
  const folder = begin('folder')
  google = await folder.page()
  expect(google.searchParams.get('allow_folder_selection')).toBe('true')
  expect(google.searchParams.get('mimetypes')).toBe('application/vnd.google-apps.folder')
})

it('an answer with a wrong state, host, path or method is not heard', async () => {
  const { answer, page } = begin()
  const google = await page()
  const wrong = [
    comeBack(google, { code: 'x', state: 'other' }),
    comeBack(google, { code: 'x' }, { host: 'evil.test' }),
    comeBack(google, { code: 'x' }, { path: 'favicon.ico' }),
    comeBack(google, { code: 'x' }, { method: 'POST' }),
  ]
  for (const { status, text } of await Promise.all(wrong)) expect([status, text]).toEqual([404, ''])
  await comeBack(google, { code: 'right' })
  expect((await answer).code).toBe('right')
})

it('a refusal, a cancel, no answer in time and no browser end the wait and free the port', async () => {
  const refused = begin()
  let google = await refused.page()
  await comeBack(google, { error: 'access_denied' })
  await expect(refused.answer).rejects.toThrow('cancelled')

  const given = begin()
  google = await given.page()
  given.signIn.cancel('challenge')
  await expect(given.answer).rejects.toThrow('cancelled')
  await vi.waitFor(() => expect(comeBack(google, { code: 'c' })).rejects.toThrow())

  await expect(begin('sign-in', 20).answer).rejects.toThrow('cancelled')

  signIn = new CloudSignIn(async () => Promise.reject(new Error('no browser')))
  await expect(signIn.start(...asked())).rejects.toThrow('failed')
})

it('the same sign-in asked for again opens the same page; another one ends it', async () => {
  const { open, answer, page, signIn: app } = begin()
  const first = await page()
  const again = app.start(...asked())
  expect((await page(1)).href).toBe(first.href)
  const other = app.start(...asked('open', 'another'))
  await expect(answer).rejects.toThrow('cancelled')
  await expect(again).rejects.toThrow('cancelled')
  // the page of the one that ended says so late
  app.cancel('challenge')
  await comeBack(await page(2), { code: 'c', picked_file_ids: 'f1' })
  expect((await other).ids).toEqual(['f1'])
  expect(open).toHaveBeenCalledTimes(3)
})

it('a sign-in given up while it starts opens no page', async () => {
  const { open, answer, signIn: app } = begin()
  app.cancel('challenge')
  await expect(answer).rejects.toThrow('cancelled')
  await new Promise((resolve) => setImmediate(() => setImmediate(resolve)))
  expect(open).not.toHaveBeenCalled()
})
