// SPDX-License-Identifier: MIT
// A template's creation time (docs/spec/template-semantics.md, Creation time).
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadCatalog, validateTemplate } from '../scripts/validate-core.mjs'
import { backfillCreated, carryCreated, withCreated } from '../tools/lib/created.mjs'

// the catalogue is read once: reading it again for each case ran past the test's timeout
let catalog: ReturnType<typeof loadCatalog> | undefined
const createdErrors = (t: unknown, file: string) =>
  validateTemplate(t, file, (catalog ??= loadCatalog())).filter((e: string) =>
    e.includes('created'),
  )

describe('the creation time', () => {
  it('the validator requires created in ISO 8601 UTC to the second', () => {
    const dir = join(import.meta.dirname, '..', 'templates')
    const file = readdirSync(dir).find((f) => f.endsWith('.json'))!
    const t = JSON.parse(readFileSync(join(dir, file), 'utf8'))
    expect(createdErrors({ ...t, created: '2026-10-08T14:03:22Z' }, file)).toEqual([])
    const { created: _, ...without } = t
    expect(createdErrors(without, file)).toHaveLength(1)
    for (const created of [
      '2026-10-08',
      '2026-10-08T14:03Z',
      '2026-10-08T14:03:22.123Z',
      '2026-10-08T14:03:22+02:00',
      '2026-10-08 14:03:22Z',
      '2026-02-30T14:03:22Z',
      '2026-10-08T25:03:22Z',
      1791200000,
      '',
    ])
      expect(createdErrors({ ...t, created }, file), String(created)).toHaveLength(1)
  })

  it('the backfill adds one line after id and keeps every other byte', () => {
    const text = '{\n  "id": "poster-x",\n  "name": "X",\n  "tags": ["a"]\n}\n'
    expect(withCreated(text, '2026-10-08T14:03:22Z')).toBe(
      '{\n  "id": "poster-x",\n  "created": "2026-10-08T14:03:22Z",\n  "name": "X",\n  "tags": ["a"]\n}\n',
    )
    // another indent, id not first, id last
    expect(withCreated('{\n "name": "X",\n "id": "p"\n}', '2026-10-08T14:03:22Z')).toBe(
      '{\n "name": "X",\n "id": "p",\n "created": "2026-10-08T14:03:22Z"\n}',
    )
    // an element id inside the pages is not the template's
    const nested = '{"pages": [{"id": "p1"}], "id": "t"}'
    expect(withCreated(nested, '2026-10-08T14:03:22Z')).toBe(
      '{"pages": [{"id": "p1"}], "id": "t", "created": "2026-10-08T14:03:22Z"}',
    )
    // a time already there, after id or anywhere else, stays
    const dated = withCreated(text, '2026-10-08T14:03:22Z')
    expect(withCreated(dated, '2027-01-01T00:00:00Z')).toBe(dated)
    const elsewhere = '{"id": "t", "name": "X", "created": "2026-10-08T14:03:22Z"}'
    expect(withCreated(elsewhere, '2027-01-01T00:00:00Z')).toBe(elsewhere)
  })

  it('an import keeps the created time of the template it replaces and dates a new one now', () => {
    const now = new Date('2026-10-29T09:30:00.456Z')
    const theirs = '{\n  "id": "t",\n  "name": "Relaid"\n}\n'
    const ours = '{\n  "id": "t",\n  "created": "2026-10-08T14:03:22Z",\n  "name": "Old"\n}\n'
    expect(JSON.parse(carryCreated(theirs, ours, now)).created).toBe('2026-10-08T14:03:22Z')
    expect(JSON.parse(carryCreated(theirs, null, now)).created).toBe('2026-10-29T09:30:00Z')
    // a time the incoming file already has is kept
    const own = '{"id": "t", "created": "2026-01-02T03:04:05Z"}'
    expect(carryCreated(own, ours, now)).toBe(own)
  })
})

describe('the backfill', () => {
  let repo = ''
  afterEach(() => {
    if (repo) rmSync(repo, { recursive: true, force: true })
    repo = ''
  })
  const git = (args: string[], date?: string) =>
    execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], {
      cwd: repo,
      env: { ...process.env, ...(date ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : {}) },
      stdio: 'pipe',
    })
  const template = (id: string, extra = '') =>
    `{\n  "id": "${id}",\n  "name": "Name of ${id}"${extra},\n  "pages": [{"id": "p", "elements": []}]\n}\n`

  function setup() {
    repo = mkdtempSync(join(tmpdir(), 'gladoffice-created-'))
    git(['init', '-q', '-b', 'main'])
    mkdirSync(join(repo, 'old'))
    writeFileSync(join(repo, 'old', 'poster-a.json'), template('poster-a'))
    git(['add', '.'])
    git(['commit', '-q', '-m', 'a'], '2026-06-01T10:00:00Z')
    mkdirSync(join(repo, 'templates'))
    git(['mv', 'old/poster-a.json', 'templates/poster-a.json'])
    writeFileSync(join(repo, 'templates', 'poster-b.json'), template('poster-b'))
    git(['add', '.'])
    git(['commit', '-q', '-m', 'move a, add b'], '2026-07-02T11:00:00Z')
    writeFileSync(
      join(repo, 'templates', 'poster-b.json'),
      template('poster-b', ',\n  "description": "changed"'),
    )
    git(['commit', '-q', '-am', 'edit b'], '2026-08-03T12:00:00Z')
    return join(repo, 'templates')
  }
  const created = (dir: string, file: string) =>
    JSON.parse(readFileSync(join(dir, file), 'utf8')).created

  it('the backfill dates a file by the first commit that added it, through renames', () => {
    const dir = setup()
    const result = backfillCreated(dir, { now: new Date('2026-10-29T00:00:00Z') })
    expect(result.git.sort()).toEqual(['poster-a.json', 'poster-b.json'])
    expect(created(dir, 'poster-a.json')).toBe('2026-06-01T10:00:00Z')
    expect(created(dir, 'poster-b.json')).toBe('2026-07-02T11:00:00Z')
  })

  it('the backfill dates an uncommitted file now and never changes an existing created', () => {
    const dir = setup()
    writeFileSync(join(dir, 'poster-c.json'), template('poster-c'))
    writeFileSync(
      join(dir, 'poster-b.json'),
      template('poster-b', ',\n  "created": "2026-01-01T00:00:00Z"'),
    )
    const now = new Date('2026-10-29T08:09:10.500Z')
    const first = backfillCreated(dir, { now })
    expect(first).toEqual({ git: ['poster-a.json'], now: ['poster-c.json'] })
    expect(created(dir, 'poster-c.json')).toBe('2026-10-29T08:09:10Z')
    expect(created(dir, 'poster-b.json')).toBe('2026-01-01T00:00:00Z')
    const before = readdirSync(dir).map((f) => readFileSync(join(dir, f), 'utf8'))
    expect(backfillCreated(dir, { now: new Date('2027-01-01T00:00:00Z') })).toEqual({
      git: [],
      now: [],
    })
    expect(readdirSync(dir).map((f) => readFileSync(join(dir, f), 'utf8'))).toEqual(before)
  })
})
