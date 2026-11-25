// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { formatJsonLines } from '../src/json-lines'

describe('formatJsonLines', () => {
  it('reads back to the same value and orders keys head, rest, tail', () => {
    const value = { z: 1, list: [1, 2], id: 'a', a: { y: true, b: null }, version: 2 }
    const text = formatJsonLines(value, { head: ['version', 'id'], tail: ['list'] })
    expect(JSON.parse(text)).toEqual(value)
    expect(text).toBe(
      '{\n  "version": 2,\n  "id": "a",\n  "a": {"b": null, "y": true},\n  "z": 1,\n  "list": [1, 2]\n}',
    )
  })

  it('the same value in another key order gives the same text', () => {
    const a = formatJsonLines({ b: { d: 1, c: [1, { f: 2, e: 3 }] }, a: 0 })
    const b = formatJsonLines({ a: 0, b: { c: [1, { e: 3, f: 2 }], d: 1 } })
    expect(a).toBe(b)
  })

  it('spreads the lists it is told to and each item of an items key', () => {
    const value = { nodes: { b: { x: 1 }, a: { x: 2 } }, ids: ['a', 'b'] }
    const text = formatJsonLines(value, { spread: ['ids'], items: ['nodes'] })
    expect(text).toBe(
      [
        '{',
        '  "ids": [',
        '    "a",',
        '    "b"',
        '  ],',
        '  "nodes": {',
        '    "a": {',
        '      "x": 2',
        '    },',
        '    "b": {',
        '      "x": 1',
        '    }',
        '  }',
        '}',
      ].join('\n'),
    )
  })

  it('breaks a line wider than the width and writes JSON numbers, dropping undefined', () => {
    const text = formatJsonLines({ s: 'x'.repeat(120), n: [0.1 + 0.2, -0, Infinity], u: undefined }, { width: 40 })
    expect(text.split('\n').every((line) => line.length <= 40 || line.includes('xxx'))).toBe(true)
    expect(JSON.parse(text)).toEqual({ s: 'x'.repeat(120), n: [0.30000000000000004, 0, null] })
    expect(text).not.toMatch(/ $/m)
  })

  it('keeps the own key order of a keep key, all the way down', () => {
    const value = { b: 1, attrs: { z: '1', a: { y: 1, x: 2 } } }
    expect(formatJsonLines(value, { keep: ['attrs'] })).toBe(
      '{\n  "attrs": {"z": "1", "a": {"y": 1, "x": 2}},\n  "b": 1\n}',
    )
  })
})
