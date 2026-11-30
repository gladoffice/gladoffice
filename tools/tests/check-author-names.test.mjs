// SPDX-License-Identifier: Apache-2.0
// docs/spec/author-names.md (Author names of models, Acceptance).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { authorNameProblem, claudeNameProblem, readUnknownAuthors } from '../author-names.mjs'
import { checkAll } from '../check-author-names.mjs'

test('a Claude name needs the family, the version and the effort', () => {
  for (const ok of [
    'Claude Fable 5.2 medium',
    'Claude Opus 5.5 xhigh',
    'Claude Sonnet 5.5 low',
    'Claude Opus 4.8 max',
  ])
    assert.equal(claudeNameProblem(ok), null, ok)
  for (const bad of [
    'Claude Fable 5.2',
    'Fable 5.2 medium',
    'Opus 5.5',
    'Claude',
    'Claude Opus medium',
    'Claude Opus 5.5 minimal',
    'Claude Opus 5.5 unknown',
    'claude opus 5.5 medium',
  ])
    assert.match(claudeNameProblem(bad) ?? '', /Claude <Family> <version> <effort>/, bad)
})

test('a two-model name is checked part by part', () => {
  assert.equal(claudeNameProblem('Claude Fable 5.2 high + Claude Opus 5.5 high'), null)
  assert.equal(claudeNameProblem('Claude Opus 5.5 medium + GPT 6.1 Sol high'), null)
  assert.notEqual(claudeNameProblem('Claude Fable 5.2 high + Opus 5.5'), null)
  assert.notEqual(claudeNameProblem('Fable 5.2 + Opus 5.5'), null)
})

test('other makers and people named Claude pass', () => {
  for (const ok of [
    'GPT 6.2 Astra xhigh',
    'Dot',
    'Kimi K3 max',
    'Claude Debussy',
    'Frédéric Chopin',
  ])
    assert.equal(claudeNameProblem(ok), null, ok)
})

test('an unknown item passes only when the allow-list names it with its current author', () => {
  const unknown = { music: { 'corporate-o1': 'Opus 5.5' } }
  assert.equal(authorNameProblem('music', 'corporate-o1', 'Opus 5.5', unknown), null)
  assert.notEqual(authorNameProblem('music', 'corporate-o1', 'Opus 5.5 x', unknown), null)
  assert.notEqual(authorNameProblem('music', 'lofi-o1', 'Opus 5.5', unknown), null)
  assert.notEqual(authorNameProblem('pictures', 'corporate-o1', 'Opus 5.5', unknown), null)
  // every entry of the repository's list still names an author the rule would refuse
  for (const [library, items] of Object.entries(readUnknownAuthors()))
    for (const [id, author] of Object.entries(items))
      assert.notEqual(claudeNameProblem(author), null, `${library} ${id} no longer needs its entry`)
})

test('every library in the repository passes', () => {
  const { problems, counts } = checkAll()
  assert.deepEqual(problems, [])
  // a moved file must not turn the guard into a pass
  assert.ok(counts.templates >= 12000, `${counts.templates} templates`)
  assert.ok(counts.pictures >= 30000, `${counts.pictures} pictures`)
  assert.ok(counts.music >= 1500, `${counts.music} music authors`)
  assert.ok(counts['3d'] >= 13, `${counts['3d']} scenes`)
})
