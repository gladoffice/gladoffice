// SPDX-License-Identifier: Apache-2.0
// docs/spec/svg-asset-library.md, 6, Construction (the joint audit's static rules), Acceptance.
// Fixtures: library drawings before and after the 2026-11-19 joint fixes, and Fable's redraws.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { checkAsset } from '../lib/rules.mjs'

const read = (path) => readFileSync(new URL(`./fixtures/${path}`, import.meta.url), 'utf8')
const check = (path) => checkAsset(read(path), path)
/** The problems of one rule, errors and warnings. */
const found = (result, rule) => ({
  errors: result.errors.filter((p) => p.rule === rule),
  warnings: result.warnings.filter((p) => p.rule === rule),
})
/** The text with its metadata changed by `edit`. */
function withMeta(text, edit) {
  const inner = /(<gladoffice:asset[^>]*>)(.*?)(<\/gladoffice:asset>)/s.exec(text)
  const meta = JSON.parse(inner[2])
  edit(meta)
  return text.replace(inner[0], `${inner[1]}${JSON.stringify(meta)}${inner[3]}`)
}

const UMBRELLA = 'people-person-with-umbrella-flat-cut.svg'

test('a prop the hand holds but a body bone carries warns, and fails when a shipped pose takes the hand off it (held-prop-on-body)', () => {
  // Before the fix the umbrella hung from the chest; its walk keys hold the arms still.
  const before = found(check(`joint-audit/before/${UMBRELLA}`), 'held-prop-on-body')
  assert.equal(before.errors.length, 0)
  assert.equal(before.warnings.length, 1)
  assert.match(before.warnings[0].message, /x-umbrella .*hand-r.*chest/)
  // Shipping the standard walk-up key (the arms swing) takes the hand off it.
  const walking = withMeta(read(`joint-audit/before/${UMBRELLA}`), (m) => (m.poses['walk-up'] = {}))
  const lost = found(checkAsset(walking, UMBRELLA), 'held-prop-on-body')
  assert.equal(lost.errors.length, 1)
  assert.match(lost.errors[0].message, /in walk-up/)
  // Hung from the hand that holds it, it passes.
  const after = found(check(`joint-audit/after/${UMBRELLA}`), 'held-prop-on-body')
  assert.deepEqual([...after.errors, ...after.warnings], [])
})

test('worn pieces and props slung on the torso are not held props (held-prop-on-body)', () => {
  const text = read(`joint-audit/before/${UMBRELLA}`)
  // The same chest-hung shape named as a worn piece, or as a sword on the chest, is worn.
  for (const name of ['x-cape', 'x-sword'])
    assert.deepEqual(
      found(checkAsset(text.replaceAll('x-umbrella', name), UMBRELLA), 'held-prop-on-body')
        .warnings,
      [],
      name,
    )
})

test('a knee drawn a few degrees backward fails, the same knee on the hip–ankle line passes (knee-bent-backward)', () => {
  const file = 'people-barbarian-shaded-game.svg'
  // Knee pivots 5 units behind the hip–ankle line: 3°, under bend-side's 10°.
  const before = check(`joint-audit/before/${file}`)
  assert.deepEqual(
    found(before, 'knee-bent-backward').errors.map((e) => e.message.slice(0, 6)),
    ['shin-l', 'shin-r'],
  )
  assert.deepEqual(found(before, 'bend-side').errors, [])
  // Moved 3 units forward, within 2 % of the leg: the rig bends it forward.
  assert.deepEqual(found(check(`joint-audit/after/${file}`), 'knee-bent-backward').errors, [])
  // A knee drawn ahead of the line is the rig's way.
  const forward = withMeta(read(`joint-audit/before/${file}`), (m) => {
    m.bones['shin-l'].pivot = [490, 726]
  })
  assert.ok(!checkAsset(forward, file).errors.some((e) => e.message.startsWith('shin-l')))
})

test('an outline disc wider than the limb that rings the bent elbow warns, the shrunk disc passes (wide-joint-disc)', () => {
  const file = 'people-florist-rounded-cartoon.svg'
  // The hidden outline disc as wide as the outline's outer edge (radius 33.2, limb 27).
  const before = found(check(`joint-audit/before/${file}`), 'wide-joint-disc').warnings
  assert.equal(before.length, 1)
  assert.match(before[0].message, /forearm-r joint/)
  // Shrunk to the limb's half-width (26.6), the bent elbow shows no crescent.
  assert.deepEqual(found(check(`joint-audit/after/${file}`), 'wide-joint-disc').warnings, [])
})

test('a shoe top on the ankle that rings it warns (hem-on-joint)', () => {
  // The R3 toddler: the shoe's own outline round a low ankle, a ring at rest and bent.
  const file = 'people-toddler-rounded-cartoon.svg'
  const hem = found(check(`joint-audit/library/${file}`), 'hem-on-joint').warnings
  assert.equal(hem.length, 1)
  assert.match(hem[0].message, /foot-r joint/)
})

test('hair above the crown of a worn hat fails, the redraw with the hair under the hat passes (hair-above-hat)', () => {
  const file = 'people-coach-rounded-cartoon.svg'
  // The old coach under another id (its own id is a pending redraw).
  const other = read(`joint-audit/before/${file}`).replaceAll(
    'people-coach-rounded-cartoon',
    'people-team-coach-rounded-cartoon',
  )
  const before = found(checkAsset(other, file), 'hair-above-hat').errors
  assert.equal(before.length, 1)
  assert.match(before[0].message, /x-hat/)
  assert.deepEqual(found(check(`joint-audit/fable/${file}`), 'hair-above-hat').errors, [])
})

test('a listed pending redraw warns instead of failing, any other asset with the same fault fails', () => {
  // The library's old coach is listed (R4 Dot fix package): its hair warns.
  const listed = found(
    check('joint-audit/before/people-coach-rounded-cartoon.svg'),
    'hair-above-hat',
  )
  assert.equal(listed.errors.length, 0)
  assert.equal(listed.warnings.length, 1)
  assert.match(listed.warnings[0].message, /pending redraw/)
  // The barbarian is not listed: its backward knees fail.
  const knees = found(
    check('joint-audit/before/people-barbarian-shaded-game.svg'),
    'knee-bent-backward',
  )
  assert.equal(knees.errors.length, 2)
  // A listed id keeps every other rule's error.
  const text = withMeta(read(`joint-audit/before/${UMBRELLA}`), (m) => {
    m.id = 'people-coach-rounded-cartoon'
    m.poses['walk-up'] = {}
  })
  assert.equal(found(checkAsset(text, UMBRELLA), 'held-prop-on-body').errors.length, 1)
})

test('the joint-recipe references pass the joint-audit rules', () => {
  const rules = [
    'held-prop-on-body',
    'knee-bent-backward',
    'wide-joint-disc',
    'hem-on-joint',
    'hair-above-hat',
  ]
  for (const file of [
    'animals-cat-tabby-rounded-cartoon.svg',
    'people-goblin-scout-shaded-game.svg',
  ]) {
    const r = check(file)
    assert.deepEqual(
      [...r.errors, ...r.warnings].filter((p) => rules.includes(p.rule)),
      [],
      file,
    )
  }
})
