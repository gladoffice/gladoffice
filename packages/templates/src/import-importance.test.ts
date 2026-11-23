// SPDX-License-Identifier: MIT
// The Dot scoring package's import (template-semantics.md, Importance and the library's
// order, Where it comes from).
import { describe, expect, it } from 'vitest'
import { planImportance } from '../tools/import-importance.mjs'

const OCCASIONS = new Set(['christmas', 'diwali', 'easter', 'halloween', 'holi', 'pi-day'])

const files: Record<string, string> = {
  'poster-a':
    '{\n  "id": "poster-a",\n  "created": "2026-10-08T14:03:22Z",\n  "name": "A",\n  "styles": [\n    "woodcut"\n  ],\n  "looks": [\n    "full-bleed"\n  ],\n  "uses": []\n}\n',
  'poster-b':
    '{\n "id": "poster-b",\n "created": "2026-10-08T14:03:22Z",\n "importance": 10,\n "name": "B",\n "occasions": [\n  "christmas"\n ],\n "uses": []\n}\n',
  'poster-c': '{\n  "id": "poster-c",\n  "created": "2026-10-08T14:03:22Z",\n  "name": "C"\n}\n',
  'poster-d': '{\n  "id": "poster-d",\n  "created": "2026-10-08T14:03:22Z",\n  "name": "D"\n}\n',
}
const plan = (tsv: string) => planImportance(tsv, (id: string) => files[id], OCCASIONS)

describe('import-importance', () => {
  it('the import sets importance and merges occasions keeping every other byte', () => {
    const { errors, changes } = plan(
      [
        '# scored 2026-11-23',
        'poster-a\t72\tdiwali,holi',
        '',
        'poster-b\t55\tdiwali,christmas',
        'poster-c\t0\t',
      ].join('\n'),
    )
    expect(errors).toEqual([])
    // importance after created, a new occasions after looks
    expect(changes.get('poster-a')).toBe(
      '{\n  "id": "poster-a",\n  "created": "2026-10-08T14:03:22Z",\n  "importance": 72,\n  "name": "A",\n  "styles": [\n    "woodcut"\n  ],\n  "looks": [\n    "full-bleed"\n  ],\n  "occasions": [\n    "diwali",\n    "holi"\n  ],\n  "uses": []\n}\n',
    )
    // an existing importance replaced; the template's own occasions first, no repeats
    expect(changes.get('poster-b')).toBe(
      '{\n "id": "poster-b",\n "created": "2026-10-08T14:03:22Z",\n "importance": 55,\n "name": "B",\n "occasions": [\n  "christmas",\n  "diwali"\n ],\n "uses": []\n}\n',
    )
    // an empty occasion column adds none
    expect(changes.get('poster-c')).toBe(
      '{\n  "id": "poster-c",\n  "created": "2026-10-08T14:03:22Z",\n  "importance": 0,\n  "name": "C"\n}\n',
    )
    // a line with two columns only is fine too; nothing to change, nothing written
    const same = plan('poster-b\t10\tchristmas\nposter-c\t50')
    expect(same.errors).toEqual([])
    expect([...same.changes.keys()]).toEqual(['poster-c'])
  })

  it('the import edits the key JSON.parse reads when a template names it twice', () => {
    const twice =
      '{\n  "id": "poster-e",\n  "importance": 10,\n  "occasions": ["easter"],\n  "importance": 20,\n  "occasions": ["christmas"]\n}\n'
    const { errors, changes } = planImportance(
      'poster-e\t50\tdiwali',
      (id: string) => (id === 'poster-e' ? twice : undefined),
      OCCASIONS,
    )
    expect(errors).toEqual([])
    const parsed = JSON.parse(changes.get('poster-e')!)
    expect(parsed.importance).toBe(50)
    expect(parsed.occasions).toEqual(['christmas', 'diwali'])
  })

  it('the import refuses unknown ids, bad importance, unknown occasions and more than 5 occasions, and writes nothing then', () => {
    const { errors, changes } = plan(
      [
        'poster-a\t72\tdiwali',
        'poster-x\t50\t',
        'poster-b\t101\t',
        'poster-c\t7.5\t',
        'poster-a\t60\t',
        'poster-d\t40\txmas',
        'poster-c\t40\tdiwali\textra',
        'poster-c',
      ].join('\n'),
    )
    expect(changes.size).toBe(0)
    expect(errors).toEqual([
      'line 2: no template "poster-x"',
      'line 3: importance "101" must be an integer 0-100',
      'line 4: importance "7.5" must be an integer 0-100',
      'line 5: "poster-a" again (line 1)',
      'line 6: unknown occasion "xmas"',
      'line 7: 4 columns, expected id, importance and occasion ids',
      'line 8: 1 column, expected id, importance and occasion ids',
    ])
    // the template's own occasion and five new ones make six
    const many = plan('poster-a\t50\tdiwali\nposter-b\t40\tdiwali,easter,halloween,holi,pi-day')
    expect(many.errors).toEqual(['line 2: poster-b would list 6 occasions, at most 5'])
    expect(many.changes.size).toBe(0)
  })
})
