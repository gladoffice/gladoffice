// SPDX-License-Identifier: Apache-2.0
// The messages of git folders' versions (docs/spec/git-folder.md, Messages).
import { expect, it } from 'vitest'
import {
  aiMessage,
  commitSummary,
  outsideAiMessage,
  restoreMessage,
  saveMessage,
  summaryEntries,
  withNote,
} from '../src/git-folder/messages'

const bytes = (text: string) => new TextEncoder().encode(text)
const entries = (files: Record<string, string>) =>
  new Map(Object.entries(files).map(([name, text]) => [name, bytes(text)]))

it('a save names the document and the pages, sheets or areas it changed', () => {
  const deck = entries({ 'document.json': '{"pages":["intro","plan","team","money","end"]}' })
  expect(commitSummary('deck.glad', ['pages/money.json', 'pages/plan.json'], deck)).toBe(
    'pages 2, 4',
  )
  expect(commitSummary('deck.glad', ['pages/team.json'], deck)).toBe('page 3')
  expect(commitSummary('deck.glad', ['document.json', 'pages/gone.json'], deck)).toBe(
    'pages removed',
  )
  expect(commitSummary('deck.glad', ['document.json'], deck)).toBe('document')
  expect(saveMessage([{ name: 'deck.glad', detail: 'pages 2, 5' }])).toBe(
    'Save: deck.glad (pages 2, 5)',
  )

  const book = entries({
    'sheets/k3f9qa.gst': '#gst 1\n#sheet name=Budget order=1000\n',
    'sheets/m2pq7a.gst': '#gst 1\n#sheet name="Q2 data" order=2000\n',
  })
  expect(commitSummary('book.gladsheet', ['sheets/m2pq7a.gst', 'sheets/k3f9qa.gst'], book)).toBe(
    'sheets Q2 data, Budget',
  )
  expect(commitSummary('book.gladsheet', ['sheets/k3f9qa.gst', 'styles/a.txt'], book)).toBe(
    'sheet Budget',
  )
  // removed sheets are named from the version before, each by its own name
  const before = entries({
    'sheets/q1aaaa.gst': '#gst 1\n#sheet name=Q1 order=500\n',
    'sheets/q2aaaa.gst': '#gst 1\n#sheet name=Q2 order=600\n',
  })
  const removedAndEdited = ['sheets/q1aaaa.gst', 'sheets/q2aaaa.gst', 'sheets/k3f9qa.gst']
  expect(commitSummary('book.gladsheet', removedAndEdited, book, before)).toBe(
    'sheets Q1, Q2, Budget',
  )
  // only the entries the words need are read
  expect(summaryEntries('book.gladsheet', ['styles/a.txt', 'sheets/q1aaaa.gst'])).toEqual([
    'sheets/q1aaaa.gst',
  ])
  expect(summaryEntries('deck.glad', ['pages/a.json', 'media/x.png'])).toEqual(['document.json'])
  expect(summaryEntries('report.gladdoc', ['text/document.gdt'])).toEqual([])

  expect(
    commitSummary(
      'report.gladdoc',
      ['media/ab.png', 'text/document.gdt', 'comments/c1.gdt', 'text/header1.gdt', 'parts/x'],
      new Map(),
    ),
  ).toBe('text, headers and footers, comments and 2 more')
  expect(commitSummary('report.gladdoc', ['styles/_481eading1.xml'], new Map())).toBe('styles')
  // a single file has no detail
  expect(commitSummary('song.gladmusic', [''], new Map())).toBe('')
  expect(saveMessage([{ name: 'song.gladmusic', detail: '' }])).toBe('Save: song.gladmusic')
})

it('several files are counted and an AI edit carries the instruction on one short line', () => {
  expect(saveMessage([{ name: 'a.svg' }, { name: 'b.glad' }, { name: 'c.gladdoc' }])).toBe(
    'Save: 3 files',
  )
  expect(aiMessage('Make the title\n  bigger')).toBe('AI: Make the title bigger')
  const long = aiMessage(`Rewrite ${'every paragraph '.repeat(10)}`)
  expect([...long].length).toBeLessThanOrEqual(72)
  expect(long.endsWith('…')).toBe(true)
  expect(restoreMessage('1 Dec 2026, 14:05')).toBe('Restore to 1 Dec 2026, 14:05 version')
  // an outside agent has no instruction: its name and the tools it called
  expect(outsideAiMessage('Claude Code', ['docs_apply', 'docs_apply', 'tab_execute'])).toBe(
    'AI: Claude Code (docs_apply, tab_execute)',
  )
  expect(outsideAiMessage('', ['design_apply'])).toBe('AI: outside agent (design_apply)')
})

it('a note leads and the generated message follows', () => {
  expect(withNote('Sent to Anna', 'Save: report.gladdoc (text)')).toBe(
    'Sent to Anna\n\nSave: report.gladdoc (text)',
  )
  expect(withNote('  ', 'Save: report.gladdoc')).toBe('Save: report.gladdoc')
})
