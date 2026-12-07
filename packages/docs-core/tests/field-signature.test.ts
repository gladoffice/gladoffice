// SPDX-License-Identifier: Apache-2.0
// A block's fields as the whole-document check compares them (field-signature.ts).
import { describe, expect, it } from 'vitest'
import {
  expectedFields,
  fieldDifference,
  fieldSignature,
} from '../src/editor/convert/field-signature'

const simple = (instr: string, shown: string, extra = '') =>
  `<w:fldSimple w:instr="${instr}"${extra}><w:r><w:t>${shown}</w:t></w:r></w:fldSimple>`
const complex = (instr: string, shown: string, begin = '<w:fldChar w:fldCharType="begin"/>') =>
  `<w:r>${begin}</w:r><w:r><w:instrText> ${instr} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>${shown}</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`

describe('fieldSignature', () => {
  it('reads every field, marking those the editor does not show', () => {
    const xml =
      `<w:p>${simple('DATE', '2026')}${simple('PAGE', '1', ' w:fldLock="1"')}` +
      `<w:fldSimple w:instr="REF A"><w:r><w:t>See </w:t></w:r>${simple('TIME', '9')}</w:fldSimple>` +
      complex(
        'FORMTEXT',
        'x',
        '<w:fldChar w:fldCharType="begin"><w:ffData><w:name w:val="F"/></w:ffData></w:fldChar>',
      ) +
      `<w:r><w:pict><w:txbxContent><w:p>${simple('SEQ Figure', '1')}</w:p></w:txbxContent></w:pict></w:r></w:p>`
    expect(fieldSignature(xml)).toEqual(
      [
        'DATE',
        '!locked|PAGE',
        'REF A',
        '!nested|TIME',
        '!form <w:name w:val="F"/>|FORMTEXT',
        '!box|SEQ Figure',
      ].sort(),
    )
  })

  it('reads a slice of a part: a content control member with its closing tags', () => {
    expect(fieldSignature(`<w:p>${simple('DATE', '2026')}</w:p></w:sdtContent></w:sdt>`)).toEqual([
      'DATE',
    ])
  })

  it('reads an index entry with its switches in full', () => {
    expect(fieldSignature(`<w:fldSimple w:instr='XE "Dog" \\t "See Hound"'/>`)).toEqual([
      'XE "Dog" \\t "See Hound"',
    ])
  })

  it('reads a check box the same with or without its state, and an empty tag with a space', () => {
    const box = (data: string) =>
      complex(
        'FORMCHECKBOX',
        '',
        `<w:fldChar w:fldCharType="begin"><w:ffData><w:name w:val="C" />${data}</w:ffData></w:fldChar>`,
      )
    const plain = fieldSignature(box('<w:checkBox ><w:default w:val="0"/></w:checkBox>'))
    expect(
      fieldSignature(box('<w:checkBox><w:default w:val="0"/><w:checked w:val="0"/></w:checkBox>')),
    ).toEqual(plain)
    expect(plain).toEqual([
      '!form <w:name w:val="C"/><w:checkBox><w:default w:val="0"/></w:checkBox>|FORMCHECKBOX',
    ])
  })
})

describe('expectedFields and fieldDifference', () => {
  const change = (fields: string[], written: string[], before: string[], after: string[]) =>
    fieldDifference(expectedFields(fields, before, after), written)

  it('lets the editor remove, make and edit a field it shows', () => {
    expect(change(['DATE'], ['TIME'], ['DATE'], ['TIME'])).toBeNull()
  })

  it('refuses a field lost, one written the editor did not make, and any change to one it does not show', () => {
    expect(change(['DATE'], [], ['DATE'], ['DATE'])).toMatch(/lost/)
    expect(change([], ['DATE'], [], [])).toMatch(/did not make/)
    expect(change(['!box|SEQ Figure'], [], [], [])).toMatch(/does not show/)
  })

  it('lets the writer end a field the file never ended', () => {
    expect(change(['~!tracked|HYPERLINK'], ['!tracked|HYPERLINK'], [], [])).toBeNull()
  })

  it('a locked field and a form field the editor deleted go', () => {
    expect(change(['!locked|DATE'], [], ['DATE'], [])).toBeNull()
    expect(change(['!form <w:name w:val="C"/>|FORMCHECKBOX'], [], ['FORMCHECKBOX'], [])).toBeNull()
  })

  it('a field another field shows the result of stays, whatever the editor deleted', () => {
    expect(change(['!nested|PAGE'], [], ['PAGE'], [])).toMatch(/does not show/)
  })
})
