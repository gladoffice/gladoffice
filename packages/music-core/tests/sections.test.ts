// SPDX-License-Identifier: Apache-2.0
// The section ops: renaming and deleting a section (docs/spec/music.md, Structure).
import { describe, expect, it } from 'vitest'
import { rejected, sample, undoable } from './helpers'

describe('music section ops', () => {
  it('rename_section renames a section and keeps its id, bars and form places', () => {
    const doc = sample()
    const section = doc.sections[1]!
    const renamed = undoable(doc, [{ op: 'rename_section', section: section.id, name: 'Chorus' }])
    const after = renamed.sections.find((s) => s.id === section.id)!
    expect(after.name).toBe('Chorus')
    expect(after.bars).toEqual(section.bars)
    expect(renamed.form).toEqual(doc.form)
    // a blank name and an unknown section are refused
    expect(rejected(doc, [{ op: 'rename_section', section: section.id, name: '' }])).toMatchObject({
      index: 0,
      op: 'rename_section',
    })
    expect(rejected(doc, [{ op: 'rename_section', section: 'nope', name: 'X' }])).toMatchObject({
      index: 0,
      op: 'rename_section',
    })
  })

  it('delete_section removes the section and every place it has in the form', () => {
    const doc = sample()
    const section = doc.sections.find((s) => doc.form.filter((id) => id === s.id).length > 0)!
    const deleted = undoable(doc, [{ op: 'delete_section', section: section.id }])
    expect(deleted.sections.map((s) => s.id)).not.toContain(section.id)
    expect(deleted.sections).toHaveLength(doc.sections.length - 1)
    expect(deleted.form).toEqual(doc.form.filter((id) => id !== section.id))
  })

  it('delete_section refuses the last section and a form that would be empty', () => {
    const doc = sample()
    const only = undoable(doc, [{ op: 'set_form', form: [doc.sections[0]!.id] }])
    expect(rejected(only, [{ op: 'delete_section', section: doc.sections[0]!.id }])).toMatchObject({
      op: 'delete_section',
      error: expect.stringContaining('form'),
    })
    let one = doc
    for (const s of doc.sections.slice(1))
      one = undoable(one, [
        { op: 'set_form', form: [doc.sections[0]!.id] },
        { op: 'delete_section', section: s.id },
      ])
    expect(one.sections).toHaveLength(1)
    expect(rejected(one, [{ op: 'delete_section', section: one.sections[0]!.id }])).toMatchObject({
      op: 'delete_section',
      error: expect.stringContaining('at least one section'),
    })
  })
})
