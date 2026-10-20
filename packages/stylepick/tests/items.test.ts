// SPDX-License-Identifier: Apache-2.0
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { STYLE_ITEMS } from '@gladoffice/artboard/model'
import { ITEMS } from '../src/items/types'
import { checkItems, writeItem } from '../tools/lib/items'
import { readFileSync } from 'node:fs'

let root = ''
afterEach(() => rmSync(root, { recursive: true, force: true }))

function withLines(options: unknown[]) {
  root = mkdtempSync(join(tmpdir(), 'items-'))
  mkdirSync(join(root, 'data/items'), { recursive: true })
  writeFileSync(join(root, 'data/items/lines.json'), JSON.stringify(options))
}
const name = { en: 'X', zh: 'X' }
const opt = (id: string, extra: object = {}) => ({ id, name, suits: {}, values: {}, ...extra })
const run = (checks = {}) =>
  checkItems(
    root,
    ['luminance', 'nature'],
    new Set(['painting', 'painting/ink']),
    ['en', 'zh'],
    checks,
  ).map((i) => i.message)

describe('item option files', () => {
  test('the items are the artboard style items', () => {
    expect([...ITEMS]).toEqual([...STYLE_ITEMS])
  })

  test('a missing item file is not an error yet', () => {
    root = mkdtempSync(join(tmpdir(), 'items-'))
    expect(run()).toEqual([])
  })

  test('ids are unique and names complete', () => {
    withLines([opt('x'), opt('x'), opt('y', { name: { en: 'Y' } })])
    expect(run()).toEqual(['lines: duplicate id x', 'lines y: no zh name'])
  })

  test('suits use known axes, the range −2…2 and known categories', () => {
    withLines([
      opt('a', { suits: { temperament: { foo: 1 } } }),
      opt('b', { suits: { temperament: { luminance: -3 } } }),
      opt('c', { suits: { categories: ['zzz'] } }),
    ])
    expect(run()).toEqual([
      'lines a: unknown axis foo',
      'lines b: temperament luminance out of −2…2',
      'lines c: unknown category zzz',
    ])
  })

  test('the item value check runs on values, prefixed with item and id', () => {
    withLines([opt('a', { values: { width: -1 } })])
    const checks = {
      lines: (v: unknown, err: (m: string) => void) => {
        if ((v as { width: number }).width < 0) err('width below 0')
      },
    }
    expect(run(checks)).toEqual(['lines a: width below 0'])
  })

  test('rewriting an item file keeps translations only while the English name is the same', () => {
    withLines([
      { ...opt('a'), name: { en: 'Old', zh: '旧', fr: 'Ancien' } },
      { ...opt('b'), name: { en: 'Same', zh: '同' } },
    ])
    writeItem(
      'lines',
      [
        { ...opt('a'), name: { en: 'New' } },
        { ...opt('b'), name: { en: 'Same' } },
        { ...opt('c'), name: { en: 'C' } },
      ],
      root,
    )
    const out = JSON.parse(readFileSync(join(root, 'data/items/lines.json'), 'utf8'))
    expect(out.map((o: { name: object }) => o.name)).toEqual([
      { en: 'New' },
      { en: 'Same', zh: '同' },
      { en: 'C' },
    ])
  })
})
