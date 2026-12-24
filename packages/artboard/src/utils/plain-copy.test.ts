// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest'
import { plainCopy } from './plain-copy'

const awkward = () => ({
  text: 'a\u2028"\\\ud800',
  missing: undefined,
  numbers: [0, -0, 1.5, 1e300, NaN, Infinity, -Infinity],
  list: [undefined, null, false, '', { gone: undefined, kept: { deep: [[]] } }],
  empty: {},
  [Symbol('mark')]: 'dropped',
  2: 'second',
  1: 'first',
})

it('a plain copy holds what a JSON copy holds, in the same order, without making the text', () => {
  const value = awkward()
  const json = JSON.parse(JSON.stringify(value))
  const stringify = vi.spyOn(JSON, 'stringify')
  const copy = plainCopy(value)
  expect(stringify).not.toHaveBeenCalled()
  stringify.mockRestore()
  expect(copy).toStrictEqual(json)
  expect(Object.is(copy.numbers[1], 0)).toBe(true)
  expect(JSON.stringify(copy)).toBe(JSON.stringify(json))
})

it('a plain copy shares no object with its source and reads through a proxy', () => {
  const source = { pages: [{ id: 'a', elements: [{ id: 'b' }] }] }
  const copy = plainCopy(new Proxy(source, {}))
  source.pages[0]!.elements[0]!.id = 'changed'
  expect(copy.pages[0]!.elements[0]!.id).toBe('b')
  expect(() => structuredClone(copy)).not.toThrow()
})
