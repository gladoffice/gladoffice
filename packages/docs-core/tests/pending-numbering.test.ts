// SPDX-License-Identifier: Apache-2.0
// Pending list numbering (docs/spec/docs-shared-agent.md, List numbering): the marker overlay
// is a function of the file's definitions and the pending state, and the agent's list access
// writes the same pending state the ribbon and dialogs write.
import { expect, it } from 'vitest'
import type { NumberingDef } from '@gladoffice/docx-engine'
import { EMPTY_PENDING_NUMBERING, type PendingNumbering } from '../src/editor/pending-numbering'
import { pendingNumberingDefs } from '../src/editor/numbering-overlay'
import { pendingListAccess } from '../src/ai/list-ops'

const parsedDef: NumberingDef = {
  numId: '3',
  abstractNumId: '7',
  levels: {
    0: { numFmt: 'decimal', lvlText: '%1.', start: 1, indentLeft: 720, hanging: 360 },
    1: { numFmt: 'lowerLetter', lvlText: '%2)', start: 1, indentLeft: 1440, hanging: 360 },
  },
  startOverrides: {},
}
const parsed = new Map([['3', parsedDef]])

it('the overlay is a function of the file definitions and the pending numbering', () => {
  expect(pendingNumberingDefs(parsed, EMPTY_PENDING_NUMBERING)).toEqual(parsed)
  const pending: PendingNumbering = {
    newDefs: [
      { numId: '8', kind: 'bullet' },
      {
        numId: '9',
        kind: 'ordered',
        levels: [{ numFmt: 'upperRoman', lvlText: '%1.', indentLeft: 360, hanging: 360 }],
      },
    ],
    restartNums: [
      { numId: '10', abstractNumId: '7', startOverrides: { 0: 4 } },
      { numId: '11', abstractNumId: 'pending-9', startOverrides: { 0: 2 } },
    ],
    levelEdits: [
      {
        abstractNumId: '7',
        ilvl: 1,
        level: { numFmt: 'upperLetter', lvlText: '(%2)', indentLeft: 1080, hanging: 360 },
      },
    ],
    picBullets: [],
  }
  const defs = pendingNumberingDefs(parsed, pending)
  // a new definition without levels takes the default five of its kind
  expect(defs.get('8')).toMatchObject({ abstractNumId: 'pending-8' })
  expect(Object.keys(defs.get('8')!.levels)).toHaveLength(5)
  expect(defs.get('8')!.levels[0]).toMatchObject({ numFmt: 'bullet', indentLeft: 720 })
  expect(defs.get('9')!.levels[0]).toMatchObject({ numFmt: 'upperRoman', start: 1 })
  // a restart shares the source's levels and starts its level anew
  expect(defs.get('10')).toMatchObject({ abstractNumId: '7', startOverrides: { 0: 4 } })
  expect(defs.get('11')).toMatchObject({ abstractNumId: 'pending-9', startOverrides: { 0: 2 } })
  expect(defs.get('11')!.levels[0].numFmt).toBe('upperRoman')
  // a level edit reaches every list over that definition, restarts included
  for (const id of ['3', '10']) expect(defs.get(id)!.levels[1]).toMatchObject({ lvlText: '(%2)' })
  expect(defs.get('3')!.levels[0]).toEqual(parsedDef.levels[0])
  // the file's definitions are never changed
  expect(parsedDef.levels[1].lvlText).toBe('%2)')
})

it('the list access writes pending numbering with free ids', () => {
  // the command line's new list ids are pending definitions too
  let pending: PendingNumbering = {
    ...EMPTY_PENDING_NUMBERING,
    newDefs: [{ numId: '4', kind: 'bullet' }],
  }
  const lists = pendingListAccess({
    parsed: () => parsed,
    get: () => pending,
    set: (next) => (pending = next),
  })
  const made = lists.create([{ numFmt: 'decimal', lvlText: '%1.', indentLeft: 720, hanging: 360 }])
  expect(made).toBe('5')
  expect(lists.def(made)?.levels[0].numFmt).toBe('decimal')
  const restarted = lists.restart('3', 0, 7)
  expect(restarted).toBe('6')
  expect(pending.restartNums).toEqual([
    { numId: '6', abstractNumId: '7', startOverrides: { 0: 7 } },
  ])
  expect(lists.restart('99', 0, 1)).toBeNull()
  expect(lists.editLevel('3', 0, { numFmt: 'upperRoman' })).toBe(true)
  expect(pending.levelEdits[0]).toMatchObject({
    abstractNumId: '7',
    ilvl: 0,
    level: { numFmt: 'upperRoman', lvlText: '%1.', indentLeft: 720 },
  })
  // a level of a pending definition is rewritten in place
  expect(lists.editLevel(made, 1, { lvlText: '%1.%2' })).toBe(true)
  expect(pending.newDefs[1].levels?.[1]).toMatchObject({ lvlText: '%1.%2' })
  expect(lists.def('6')?.levels[0].numFmt).toBe('upperRoman')
})
