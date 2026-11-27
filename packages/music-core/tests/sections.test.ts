// SPDX-License-Identifier: Apache-2.0
// The section ops: renaming and deleting a section (docs/spec/music.md, Structure).
import { describe, expect, it } from 'vitest'
import { rejected, sample, undoable } from './helpers'

describe('music section ops', () => {
  it('renameSection renames a section and keeps its id, bars and form places', () => {
    const doc = sample()
    const section = doc.sections[1]!
    const renamed = undoable(doc, [{ op: 'renameSection', section: section.id, name: 'Chorus' }])
    const after = renamed.sections.find((s) => s.id === section.id)!
    expect(after.name).toBe('Chorus')
    expect(after.bars).toEqual(section.bars)
    expect(renamed.form).toEqual(doc.form)
    // a blank name and an unknown section are refused
    expect(rejected(doc, [{ op: 'renameSection', section: section.id, name: '' }])).toMatchObject({
      index: 0,
      op: 'renameSection',
    })
    expect(rejected(doc, [{ op: 'renameSection', section: 'nope', name: 'X' }])).toMatchObject({
      index: 0,
      op: 'renameSection',
    })
  })

  it('deleteSection removes the section and every place it has in the form', () => {
    const doc = sample()
    const section = doc.sections.find((s) => doc.form.filter((id) => id === s.id).length > 0)!
    const deleted = undoable(doc, [{ op: 'deleteSection', section: section.id }])
    expect(deleted.sections.map((s) => s.id)).not.toContain(section.id)
    expect(deleted.sections).toHaveLength(doc.sections.length - 1)
    expect(deleted.form).toEqual(doc.form.filter((id) => id !== section.id))
  })

  it('deleteSection refuses the last section and a form that would be empty', () => {
    const doc = sample()
    const only = undoable(doc, [{ op: 'setForm', form: [doc.sections[0]!.id] }])
    expect(rejected(only, [{ op: 'deleteSection', section: doc.sections[0]!.id }])).toMatchObject({
      op: 'deleteSection',
      error: expect.stringContaining('form'),
    })
    let one = doc
    for (const s of doc.sections.slice(1))
      one = undoable(one, [
        { op: 'setForm', form: [doc.sections[0]!.id] },
        { op: 'deleteSection', section: s.id },
      ])
    expect(one.sections).toHaveLength(1)
    expect(rejected(one, [{ op: 'deleteSection', section: one.sections[0]!.id }])).toMatchObject({
      op: 'deleteSection',
      error: expect.stringContaining('at least one section'),
    })
  })
})
