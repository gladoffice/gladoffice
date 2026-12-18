// SPDX-License-Identifier: Apache-2.0
// A remembered key encrypted with a passphrase (docs/spec/ai.md, Encrypt the API key with a
// passphrase): stored sealed, opened once per page through our own dialog.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

// each passphrase costs a real 600,000-round PBKDF2, slow on a loaded machine
vi.setConfig({ testTimeout: 120_000 })

const stored = vi.hoisted(() => new Map<string, unknown>())
vi.mock('@gladoffice/platform', () => ({
  platform: {
    settings: {
      get: async (key: string, fallback: unknown) => (stored.has(key) ? stored.get(key) : fallback),
      set: async (key: string, value: unknown) => {
        stored.set(key, structuredClone(value))
      },
    },
  },
}))
// the dialog: each answer is typed in turn until one opens the key; null is Cancel
const dialog = vi.hoisted(() => ({ answers: [] as (string | null)[], opened: 0, wrong: 0 }))
vi.mock('../src/key-unlock', () => ({
  askPassphrase: async (check: (passphrase: string) => Promise<boolean>) => {
    dialog.opened++
    for (;;) {
      const answer = dialog.answers.shift()
      if (answer == null) return false
      if (await check(answer)) return true
      dialog.wrong++
    }
  },
}))

const STORAGE_KEY = 'gladoffice.ai.configuration'
const KEY = 'sk-fake-passphrase-key'
const config = {
  provider: 'openai' as const,
  apiKey: KEY,
  model: 'gpt-x',
  remember: true,
  verified: true as const,
}
type Settings = typeof import('../src/settings')
/** a page load: its own copy of the settings module */
async function openPage(): Promise<Settings> {
  vi.resetModules()
  return import('../src/settings')
}
const sent: string[] = []
beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      sent.push(new Headers(init.headers).get('authorization') ?? '')
      return new Response('{}')
    }),
  )
})
afterEach(() => {
  stored.clear()
  sent.length = 0
  Object.assign(dialog, { answers: [], opened: 0, wrong: 0 })
  vi.unstubAllGlobals()
})
const keyed = (settings: Settings) =>
  settings.keyedFetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { authorization: `Bearer ${settings.KEY_HELD_BY_SHELL}` },
  })
const record = () => stored.get(STORAGE_KEY) as Record<string, unknown>
const sealedOf = () => record().sealed as { salt: string; iv: string }

it('an encrypted key is stored sealed and unlocked once per page', async () => {
  const a = await openPage()
  await a.setConfiguration(config, { passphrase: 'pass phrase' })
  expect(JSON.stringify(record())).not.toContain(KEY)
  expect(JSON.stringify(record())).not.toContain('pass phrase')
  expect(record().apiKey).toBe('')
  // the page that set it holds the derived key: no question
  await keyed(a)
  expect(dialog.opened).toBe(0)
  expect(a.isKeySealed()).toBe(true)
  // a reload: the assistant is there, the first keyed request asks, once
  const b = await openPage()
  const shown = await b.getConfiguration()
  expect(shown?.apiKey).toBe(b.KEY_HELD_BY_SHELL)
  expect(shown).not.toHaveProperty('sealed')
  expect(b.getAgentAccess().available).toBe(true)
  expect(dialog.opened).toBe(0)
  dialog.answers = ['pass phrase']
  await keyed(b)
  await keyed(b)
  expect(dialog.opened).toBe(1)
  expect(sent).toEqual([`Bearer ${KEY}`, `Bearer ${KEY}`, `Bearer ${KEY}`])
})

it('a wrong passphrase unlocks nothing and Cancel sends nothing', async () => {
  await (await openPage()).setConfiguration(config, { passphrase: 'pass phrase' })
  const b = await openPage()
  dialog.answers = ['not it', null]
  await expect(keyed(b)).rejects.toThrow()
  expect(dialog.wrong).toBe(1)
  expect(sent).toEqual([])
  // the next request asks again
  dialog.answers = ['pass phrase']
  await keyed(b)
  expect(dialog.opened).toBe(2)
  expect(sent).toEqual([`Bearer ${KEY}`])
})

it('two requests waiting for the passphrase share one dialog', async () => {
  await (await openPage()).setConfiguration(config, { passphrase: 'pass phrase' })
  const b = await openPage()
  dialog.answers = ['pass phrase']
  await Promise.all([keyed(b), keyed(b)])
  expect(dialog.opened).toBe(1)
  expect(sent).toEqual([`Bearer ${KEY}`, `Bearer ${KEY}`])
})

it('saving with an empty passphrase keeps the current one; a new one seals again', async () => {
  await (await openPage()).setConfiguration(config, { passphrase: 'pass phrase' })
  const first = sealedOf()
  const b = await openPage()
  await b.getConfiguration()
  // the held key, kept passphrase: asks for it first
  dialog.answers = ['pass phrase']
  await b.setConfiguration({ ...config, apiKey: b.KEY_HELD_BY_SHELL, model: 'gpt-y' }, {})
  expect(dialog.opened).toBe(1)
  expect(sealedOf().salt).toBe(first.salt)
  expect(sealedOf().iv).not.toBe(first.iv)
  expect(record().model).toBe('gpt-y')
  // a new passphrase: a new salt; the old one no longer opens it
  await b.setConfiguration({ ...config, apiKey: b.KEY_HELD_BY_SHELL }, { passphrase: 'new one' })
  expect(sealedOf().salt).not.toBe(first.salt)
  const c = await openPage()
  dialog.answers = ['pass phrase', 'new one']
  await keyed(c)
  expect(dialog.wrong).toBe(1)
  expect(sent.at(-1)).toBe(`Bearer ${KEY}`)
})

it('turning encryption off stores the key plainly after the current passphrase', async () => {
  await (await openPage()).setConfiguration(config, { passphrase: 'pass phrase' })
  const b = await openPage()
  await b.getConfiguration()
  // Cancel: nothing changes
  dialog.answers = [null]
  await expect(b.setConfiguration({ ...config, apiKey: b.KEY_HELD_BY_SHELL })).rejects.toThrow()
  expect(record().sealed).toBeDefined()
  dialog.answers = ['pass phrase']
  await b.setConfiguration({ ...config, apiKey: b.KEY_HELD_BY_SHELL })
  expect(record().apiKey).toBe(KEY)
  expect(record()).not.toHaveProperty('sealed')
  expect(b.isKeySealed()).toBe(false)
  // no passphrase is set any more: there is none to keep
  await expect(b.setConfiguration(config, {})).rejects.toMatchObject({ problem: 'locked' })
})

it('the first streamed answer of a page is checked for the key it unlocked', async () => {
  await (await openPage()).setConfiguration(config, { passphrase: 'pass phrase' })
  const b = await openPage()
  const { streamCompletion } = await import('../src/client')
  const event = (delta: object, finish?: string) =>
    `data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: finish ?? null }] })}\n\n`
  const body = [
    event({ content: 'echo ' }),
    event({ content: KEY }),
    event({ content: ' and more text after it' }),
    event({}, 'stop'),
    'data: [DONE]\n\n',
  ].join('')
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(body, { headers: { 'content-type': 'text/event-stream' } })),
  )
  dialog.answers = ['pass phrase']
  let shown = ''
  await expect(
    streamCompletion(
      (await b.getConfiguration())!,
      { system: '', messages: [{ role: 'user', text: 'hi' }] },
      { onDelta: (delta) => (shown += delta) },
    ),
  ).rejects.toThrow()
  // the stream stops at the key: the text shown so far never holds it
  expect(shown).not.toContain(KEY)
  expect(shown).toBe('echo ')
})

it('Forget drops the stored key and the derived key', async () => {
  const a = await openPage()
  await a.setConfiguration(config, { passphrase: 'pass phrase' })
  const { session } = await import('../src/settings-session')
  expect(session.unlock).not.toBeNull()
  await a.forgetConfiguration()
  expect(stored.get(STORAGE_KEY)).toBeNull()
  expect(session.unlock).toBeNull()
  expect(a.isKeySealed()).toBe(false)
})
