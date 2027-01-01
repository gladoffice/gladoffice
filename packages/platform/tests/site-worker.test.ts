// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { isSiteName } from '../src/site-place'
import { siteWorkerName } from '../src/site-worker'

const named = (name: string, folder?: string) =>
  siteWorkerName({ repository: `ada/${name}`, ...(folder ? { folder } : {}) })

it('a Worker is called by its repository and folder', () => {
  expect(named('bakery')).toBe('bakery')
  expect(named('Ada.Bakery_2')).toBe('ada-bakery-2')
  expect(named('my-bakery', 'web')).toBe('my-bakery-web')
  expect(named('bakery', 'web/site')).toBe('bakery-web-site')
  expect(named('bakery', 'web-site')).toBe('bakery-web--site')
  expect(named('---')).toBe('website')
})

it('no two folders of a repository meet in one Worker, and each name is one Cloudflare takes', () => {
  const long = 'x'.repeat(70)
  const folders = ['a', 'A', 'a-', 'a_', 'a.', 'a/b', 'a-b', 'a_b', 'a.b', 'a-/b', 'A/b']
  const names = [...folders, long, `${long}y`, `${long}/y`].map((folder) => named('bakery', folder))
  expect(new Set(names).size).toBe(names.length)
  expect(names.filter((name) => !isSiteName(name))).toEqual([])
  expect(named('r'.repeat(99))).not.toBe(named('r'.repeat(100)))
  expect(isSiteName(named('r'.repeat(100), 'web'))).toBe(true)
})

it('a name that was cut stays the same, however the repository is written', () => {
  expect(named('bakery', 'a_b')).toBe('bakery-a-b-f4c13321')
  expect(named('Bakery', 'a_b')).toBe(named('bakery', 'a_b'))
})
