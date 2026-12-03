// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest'
import * as fs from 'node:fs'
import { run } from './helpers'

vi.mock('node:fs', async (original) => {
  const actual = await original<typeof import('node:fs')>()
  return { ...actual, readFileSync: vi.fn(actual.readFileSync) }
})

it('CLI category search reads only its category files', async () => {
  vi.mocked(fs.readFileSync).mockClear()
  const result = await run(['design', 'search', '海报', '--category', 'poster', '--json'])
  expect(result.code, result.stdout).toBe(0)
  expect(result.json().detail.hits.length).toBeGreaterThan(0)
  expect(
    result.json().detail.hits.every((hit: { category: string }) => hit.category === 'poster'),
  ).toBe(true)
  const files = vi
    .mocked(fs.readFileSync)
    .mock.calls.map(([path]) => String(path).replaceAll('\\', '/'))
    .filter((path) => /\/src\/(catalog|search)\//.test(path))
  expect(files.length).toBeGreaterThan(0)
  // its own category files, and the lexicon shards every category shares
  expect(
    files.every(
      (path) => path.endsWith('/poster.json') || /\/search\/lexicon\.[\w-]+\.\d+\.json$/.test(path),
    ),
  ).toBe(true)
})

it('CLI search reads only numbered lexicon shards needed by its query', async () => {
  vi.resetModules()
  vi.mocked(fs.readFileSync).mockClear()
  const { run: freshRun } = await import('./helpers')
  const result = await freshRun([
    'design',
    'search',
    'geburtstagsfeier',
    '--category',
    'invitation',
    '--json',
  ])
  expect(result.code, result.stdout).toBe(0)
  expect(result.json().detail.hits.length).toBeGreaterThan(0)
  const files = vi
    .mocked(fs.readFileSync)
    .mock.calls.map(([path]) => String(path).replaceAll('\\', '/'))
    .filter((path) => /\/search\/lexicon\./.test(path))
  expect(files.some((path) => /lexicon\.de\.\d+\.json$/.test(path))).toBe(true)
  expect(files.every((path) => /lexicon\.[\w-]+\.\d+\.json$/.test(path))).toBe(true)
  expect(files.some((path) => /lexicon\.(th|zh|ja|ko)\./.test(path))).toBe(false)
})

// second review of names first: the entry point passes its language on
it('CLI search names a template by its name in --lang first', async () => {
  const result = await run([
    'design',
    'search',
    'Promesa de papel',
    '--lang',
    'es',
    '--limit',
    '1',
    '--json',
  ])
  expect(result.code, result.stdout).toBe(0)
  expect(result.json().detail.hits[0].id).toBe('presentation-a-paper-promise-t194')
})

it('CLI search reads the shared lexicon: a German word finds English-tagged templates', async () => {
  const result = await run([
    'design',
    'search',
    'geburtstagsfeier',
    '--category',
    'invitation',
    '--json',
  ])
  expect(result.code, result.stdout).toBe(0)
  expect(result.json().detail.hits.length).toBeGreaterThan(0)
})
