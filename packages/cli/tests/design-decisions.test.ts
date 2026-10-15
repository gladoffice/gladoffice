// SPDX-License-Identifier: Apache-2.0
// Jev for the CLI's decisions (docs/spec/ai.md, Outside agents: CLI and MCP, Decisions).
// Every request goes to a mocked fetch: no test reaches a real endpoint.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { JEV_OPENROUTER_URL, JEV_TYPESAFE_URL } from '../../ai-web/src/jev'
import { run, tempDir } from './helpers'

const KEY = 'sk-test-never-printed'
const QUERY = 'annual report'

/** The process environment without any decision configuration or key. */
function cleanEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
  delete env.GLADOFFICE_DECISIONS
  delete env.TYPESAFE_API_KEY
  delete env.OPENROUTER_API_KEY
  return { ...env, ...extra }
}

interface Sent {
  url: string
  headers: Record<string, string>
  body: { model: string; state: unknown; questions: Record<string, any> }
}

let sent: Sent[]
/** answers the questions it is sent; replaced per test */
let reply: (body: Sent['body']) => Response

beforeEach(() => {
  sent = []
  reply = () => new Response('{}', { status: 500 })
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Sent['body']
    sent.push({ url, headers: init.headers as Record<string, string>, body })
    return reply(body)
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
})

/** a choice answer with all the probability on `choice` */
const choice = (option: string, options: string[]) => ({
  type: 'choice',
  choice: option,
  probabilities: Object.fromEntries(options.map((o) => [o, o === option ? 1 : 0])),
  confidence: 0.9,
})
const ok = (answers: Record<string, unknown>) =>
  new Response(JSON.stringify({ model: 'jev-latest', answers }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })

const pages = [
  { role: 'title', title: 'Solar for every roof', subtitle: 'Seed round, 2026' },
  { title: 'Why now', bullets: ['Panel prices fell 80%', 'Installers are idle'] },
  { title: 'Traction', stats: [{ value: '1,200', label: 'roofs' }] },
  { title: 'Thank you', contact: 'hello@sunroof.example' },
]
const RULE_ROLES = ['title', 'content', 'stats', 'closing']
const DECK = 'presentation-alberta-living-ornament-g7026'

async function writeDeck(env: NodeJS.ProcessEnv, topic?: string) {
  const dir = tempDir()
  const file = join(dir, 'deck.gladoffice')
  const created = await run(
    ['design', 'create', '--blank', '1920x1080', '--kind', 'deck', '--out', file, '--json'],
    { env },
  )
  expect(created.code, created.stdout).toBe(0)
  const content = join(dir, 'content.json')
  writeFileSync(content, JSON.stringify({ pages, ...(topic ? { topic } : {}) }))
  return run(['design', 'write', file, '--content', content, '--template', DECK, '--json'], {
    env,
  })
}

const search = (env: NodeJS.ProcessEnv) =>
  run(['design', 'search', QUERY, '--kind', 'deck', '--json'], { env })

describe('CLI decisions with Jev', () => {
  it('the CLI sends no decision request unless Jev is configured', async () => {
    // keys alone send nothing
    const keys = cleanEnv({ TYPESAFE_API_KEY: KEY, OPENROUTER_API_KEY: KEY })
    const found = await search(keys)
    expect(found.code, found.stdout).toBe(0)
    expect(found.json().detail.hits.length).toBeGreaterThan(1)
    expect(found.json().detail.recommended).toBeUndefined()
    expect(found.json().detail.decisions).toBe('rules')
    const written = await writeDeck(keys)
    expect(written.code, written.stdout).toBe(0)
    expect(written.json().detail).toMatchObject({ roles: RULE_ROLES, decisions: 'rules' })
    expect(written.json().warnings).toBeUndefined()
    // another value of GLADOFFICE_DECISIONS is not the opt-in
    expect(
      (await search(cleanEnv({ GLADOFFICE_DECISIONS: 'rules', TYPESAFE_API_KEY: KEY }))).code,
    ).toBe(0)
    expect(sent).toEqual([])

    // the opt-in without a key: the rules, with a warning
    const noKey = await writeDeck(cleanEnv({ GLADOFFICE_DECISIONS: 'jev' }))
    expect(noKey.code, noKey.stdout).toBe(0)
    expect(noKey.json().detail).toMatchObject({ roles: RULE_ROLES, decisions: 'rules' })
    expect(noKey.json().warnings).toEqual([
      expect.objectContaining({
        code: 'decision_failed',
        message: expect.stringMatching(/API_KEY/),
      }),
    ])
    expect(sent).toEqual([])
  })

  it('design search recommends a template by decision', async () => {
    let options: string[] = []
    reply = (body) => {
      options = Object.keys(body.questions.template.criteria)
      return ok({ template: choice(options[2]!, options) })
    }
    const r = await search(cleanEnv({ GLADOFFICE_DECISIONS: 'jev', TYPESAFE_API_KEY: KEY }))
    expect(r.code, r.stdout).toBe(0)
    const { hits, recommended, decisions } = r.json().detail
    // one request to TypeSafe's own API with the System One shapes
    expect(sent).toHaveLength(1)
    expect(sent[0]!.url).toBe(JEV_TYPESAFE_URL)
    expect(sent[0]!.headers.authorization).toBe(`Bearer ${KEY}`)
    expect(sent[0]!.body).toMatchObject({
      model: 'jev-latest',
      state: { request: QUERY },
      questions: { template: { type: 'choice' } },
    })
    // the choice is among the first five hits, and not the rules' first hit
    expect(options).toEqual(hits.slice(0, 5).map((h: { id: string }) => h.id))
    expect(recommended).toBe(hits[2].id)
    expect(decisions).toBe('jev')
    expect(r.stdout).not.toContain(KEY)
    expect(r.stdout).toContain('recommended')

    // with only an OpenRouter key the request goes through OpenRouter
    sent = []
    const viaOpenRouter = await search(
      cleanEnv({ GLADOFFICE_DECISIONS: 'jev', OPENROUTER_API_KEY: KEY }),
    )
    expect(viaOpenRouter.json().detail.recommended).toBe(hits[2].id)
    expect(sent.map((s) => s.url)).toEqual([JEV_OPENROUTER_URL])
  })

  it('design write gives pages their roles by decision or by the rules', async () => {
    reply = (body) =>
      ok(
        Object.fromEntries(
          Object.entries(body.questions).map(([id, q]) => {
            const options = Object.keys(q.criteria as object)
            return [
              id,
              choice(
                id === 'slide1' ? 'section' : id === 'slide2' ? 'content' : 'closing',
                options,
              ),
            ]
          }),
        ),
      )
    const env = cleanEnv({ GLADOFFICE_DECISIONS: 'jev', TYPESAFE_API_KEY: KEY })
    const r = await writeDeck(env, 'A solar startup raising its seed round')
    expect(r.code, r.stdout).toBe(0)
    // the page with its own role is not asked; the others are, in one request
    expect(sent).toHaveLength(1)
    expect(Object.keys(sent[0]!.body.questions)).toEqual(['slide1', 'slide2', 'slide3'])
    expect(sent[0]!.body.state).toEqual({ request: 'A solar startup raising its seed round' })
    expect(r.json().detail).toMatchObject({
      roles: ['title', 'section', 'content', 'closing'],
      decisions: 'jev',
    })
    expect(r.json().warnings).toBeUndefined()

    // without a topic the state is the first title
    sent = []
    await writeDeck(env)
    expect(sent[0]!.body.state).toEqual({ request: 'Solar for every roof' })
  })

  it('a failed decision keeps the rules and warns', async () => {
    const env = cleanEnv({ GLADOFFICE_DECISIONS: 'jev', TYPESAFE_API_KEY: KEY })
    const failures: (() => Response)[] = [
      // an error status
      () => new Response(`{"error":"bad key ${KEY}"}`, { status: 401 }),
      () => new Response('oops', { status: 500 }),
      // an answer that is not one of the options
      () => ok({ slide1: choice('nonsense', ['nonsense']) }),
      // no network
      () => {
        throw new TypeError('fetch failed')
      },
    ]
    for (const failure of failures) {
      reply = failure
      const r = await writeDeck(env)
      expect(r.code, r.stdout).toBe(0)
      expect(r.json().detail).toMatchObject({ roles: RULE_ROLES, decisions: 'rules' })
      expect(r.json().warnings).toEqual([expect.objectContaining({ code: 'decision_failed' })])
      expect(r.stdout).not.toContain(KEY)
      const found = await search(env)
      expect(found.code).toBe(0)
      expect(found.json().detail.recommended).toBeUndefined()
      expect(found.json().detail.decisions).toBe('rules')
    }
  })
})
