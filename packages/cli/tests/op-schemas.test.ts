// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it } from 'vitest'
import {
  compactSchema,
  DESCRIPTION_CHARS,
  forbiddenConstructs,
  shortDescription,
} from '../src/mcp/op-schemas'

describe('compactSchema', () => {
  it('rewrites const and type arrays, flattens unions and drops constraints', () => {
    expect(
      compactSchema({
        type: 'object',
        properties: {
          op: { type: 'string', const: 'set_cell' },
          address: { type: 'string', pattern: '^[A-Z]+[0-9]+$', description: 'A1' },
          value: { type: ['string', 'number', 'null'] },
          color: { anyOf: [{ anyOf: [{ type: 'string' }, { type: 'string' }] }, { type: 'null' }] },
          kind: { type: 'string', enum: ['a', 'b'] },
          n: { oneOf: [{ type: 'integer', minimum: 0 }] },
        },
        required: ['op'],
        additionalProperties: false,
        $schema: 'x',
      }),
    ).toEqual({
      type: 'object',
      properties: {
        op: { enum: ['set_cell'] },
        address: { type: 'string' },
        value: { anyOf: [{ type: 'string' }, { type: 'number' }, { type: 'null' }] },
        color: { anyOf: [{ type: 'string' }, { type: 'null' }] },
        kind: { enum: ['a', 'b'] },
        n: { type: 'integer' },
      },
      required: ['op'],
    })
  })

  it('caps object nesting and keeps array items at the depth of the array', () => {
    const deep = {
      type: 'object',
      properties: {
        format: {
          type: 'object',
          properties: {
            fill: {
              type: 'object',
              properties: { pattern: { type: 'string' } },
              required: ['pattern'],
            },
            stops: {
              type: 'array',
              items: { type: 'object', properties: { pos: { type: 'number' } } },
            },
          },
        },
      },
    }
    const out = compactSchema(deep)
    const format = out.properties!.format!
    expect(format.properties!.fill).toEqual({ type: 'object' })
    expect(format.properties!.stops).toEqual({ type: 'array', items: { type: 'object' } })
  })
})

describe('shortDescription', () => {
  it('collapses whitespace and cuts at a word boundary', () => {
    expect(shortDescription('  two\n words ')).toBe('two words')
    const long = shortDescription('word '.repeat(40))!
    expect(long.length).toBeLessThanOrEqual(DESCRIPTION_CHARS)
    expect(long.endsWith('…')).toBe(true)
    expect(shortDescription(undefined)).toBeUndefined()
  })
})

describe('forbiddenConstructs', () => {
  it('flags the constructs some clients reject and ignores property names', () => {
    expect(
      forbiddenConstructs({
        type: 'object',
        properties: {
          format: { type: 'string' },
          const: { type: 'string' },
          a: { type: ['string', 'null'] },
          b: { const: 1 },
          c: { $ref: '#/x' },
          d: { anyOf: [{ oneOf: [{ type: 'string' }] }] },
          e: { enum: [] },
        },
      }),
    ).toEqual(['$.a.type[]', '$.b.const', '$.c.$ref', '$.d.anyOf[0].oneOf', '$.e.enum'])
  })
})
