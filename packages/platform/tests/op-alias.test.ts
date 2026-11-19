// SPDX-License-Identifier: Apache-2.0
// Op aliases (docs/spec/agent-editors.md, Op aliases and unknown fields).
import { describe, expect, it } from 'vitest'
import { canonicalOpName, normalizeOp, normalizeOps, opAliasIndex } from '../src/op-alias'
import {
  OpError,
  rejectedOp,
  schemaFieldError,
  unknownFieldMessage,
  unknownFieldOf,
} from '../src/op-catalog'

const index = opAliasIndex([
  { op: 'insert_content' },
  { op: 'setParagraphFormat', fieldAliases: { firstLineIndent: 'indentFirstLine' } },
  { op: 'define_style', fieldAliases: { 'paragraph.indentFirstLine': 'firstLineIndent' } },
  { op: 'setLayer', fieldAliases: { hidden: '!visible' } },
  { op: 'removeElement', aliases: ['deleteElement'] },
])

describe('op aliases', () => {
  it('an op name resolves exactly, by alias, by the other casing and without the pdf prefix', () => {
    expect(canonicalOpName(index, 'insert_content')).toBe('insert_content')
    expect(canonicalOpName(index, 'insertContent')).toBe('insert_content')
    expect(canonicalOpName(index, 'set_paragraph_format')).toBe('setParagraphFormat')
    expect(canonicalOpName(index, 'deleteElement')).toBe('removeElement')
    expect(canonicalOpName(index, 'delete_element')).toBe('removeElement')
    expect(canonicalOpName(index, 'insertContnet')).toBeUndefined()
    const pdf = opAliasIndex([{ op: 'pdf_pages_rotate' }, { op: 'pdf_fields_set' }], {
      prefix: 'pdf_',
    })
    expect(canonicalOpName(pdf, 'pages_rotate')).toBe('pdf_pages_rotate')
    expect(canonicalOpName(pdf, 'pagesRotate')).toBe('pdf_pages_rotate')
    expect(canonicalOpName(pdf, 'pdfFieldsSet')).toBe('pdf_fields_set')
  })

  it('a spelling that could mean two ops resolves to none', () => {
    const both = opAliasIndex([
      { op: 'a', aliases: ['b'] },
      { op: 'c', aliases: ['b'] },
    ])
    expect(canonicalOpName(both, 'b')).toBeUndefined()
    const casing = opAliasIndex([{ op: 'move_page' }, { op: 'mover', aliases: ['movePage'] }])
    expect(canonicalOpName(casing, 'move_page')).toBe('move_page')
    expect(canonicalOpName(casing, 'movePage')).toBe('mover')
    // snake form move_page, camel form movePage: two ops
    expect(canonicalOpName(casing, 'move_Page')).toBeUndefined()
  })

  it('field aliases rename top-level and nested fields and invert a boolean', () => {
    expect(normalizeOp(index, { op: 'setParagraphFormat', firstLineIndent: 240 })).toEqual({
      op: 'setParagraphFormat',
      indentFirstLine: 240,
    })
    expect(
      normalizeOp(index, {
        op: 'defineStyle',
        paragraph: { indentFirstLine: '1cm', align: 'left' },
      }),
    ).toEqual({ op: 'define_style', paragraph: { firstLineIndent: '1cm', align: 'left' } })
    expect(normalizeOp(index, { op: 'setLayer', hidden: true })).toEqual({
      op: 'setLayer',
      visible: false,
    })
    // not a boolean: moved as it is, for the domain to refuse
    expect(normalizeOp(index, { op: 'setLayer', hidden: 'yes' })).toEqual({
      op: 'setLayer',
      visible: 'yes',
    })
  })

  it('an alias given with its canonical field is left for the unknown-field check', () => {
    const op = { op: 'setLayer', hidden: true, visible: true }
    expect(normalizeOp(index, op)).toBe(op)
  })

  it('leaves what it cannot resolve as sent, and the batch untouched when nothing changes', () => {
    const ops = [{ op: 'nope' }, 'text', null, { op: 'insert_content' }]
    expect(normalizeOps(index, ops)).toBe(ops)
    const input = [{ op: 'insertContent', html: '<p>x</p>' }]
    expect(normalizeOps(index, input)).toEqual([{ op: 'insert_content', html: '<p>x</p>' }])
    expect(input[0]!.op).toBe('insertContent')
  })
})

describe('unknown fields', () => {
  it('one wording names the field and the closest one', () => {
    const message = unknownFieldMessage('colour', ['color', 'size'])
    expect(message).toBe('unknown field "colour" (did you mean "color"?); fields: color, size')
    expect(unknownFieldOf(message)).toEqual({ field: 'colour', did_you_mean: 'color' })
    expect(unknownFieldOf(unknownFieldMessage('x', ['size'], 'font'))).toEqual({ field: 'font.x' })
  })

  it('a validator message becomes unknown_field or op_rejected', () => {
    const unknown = rejectedOp(unknownFieldMessage('colour', ['color']), { usage: 'Usage: x' })
    expect(unknown).toBeInstanceOf(OpError)
    expect(unknown.reason).toBe('unknown_field')
    expect(unknown.extra).toEqual({ usage: 'Usage: x', field: 'colour', did_you_mean: 'color' })
    expect(rejectedOp('size: must be a number').reason).toBe('op_rejected')
  })

  it('schemaFieldError refuses the first top-level field the schema does not list', () => {
    const schema = { type: 'object', properties: { op: {}, find: {}, replace: {} } }
    expect(schemaFieldError({ op: 'replaceText', find: 'a', replace: 'b' }, schema)).toBeUndefined()
    const err = schemaFieldError({ op: 'replaceText', find: 'a', replce: 'b' }, schema)!
    expect(err.reason).toBe('unknown_field')
    expect(err.extra).toMatchObject({ field: 'replce', did_you_mean: 'replace' })
  })
})
