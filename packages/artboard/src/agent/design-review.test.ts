// SPDX-License-Identifier: Apache-2.0
// docs/spec/ai.md, Design review: the measured fact check and the badness of a version.
import { describe, expect, it } from 'vitest'
import { LEFTOVER_TEXT, factCheck, keepFixes, leftoverIn, reviewMeasures } from './design-review'

const BRIEF =
  'A launch deck for Harbor Notes, a field notebook app. Pricing: Solo $6 a month, Team $10 a month. Public beta opens March 2027 at harbornotes.app. Features (offline sync, map pins, shared logs).'

describe('design review fact check', () => {
  it('the fact check lists numbers, dates, platforms and offers not in the brief', () => {
    const { notInBrief } = factCheck(
      [
        'Harbor Notes\nField notes that survive the tide',
        'Solo $6 a month\nTeam $10 a month\n50 GB storage\nCancel anytime',
        'On iOS and Android\nPublic beta March 2027\nFirst 50 teams free',
      ],
      BRIEF,
    )
    const values = notInBrief.map((item) => `${item.page}:${item.type}:${item.value}`)
    expect(values).toEqual(
      expect.arrayContaining([
        '1:number:50 GB',
        '1:offer:cancel anytime',
        '2:platform:iOS',
        '2:platform:android',
        '2:offer:free',
      ]),
    )
    // given prices and dates are not listed
    expect(values.some((v) => v.includes('$6') || v.includes('$10') || v.includes('march'))).toBe(
      false,
    )
    expect(notInBrief[0]!.context.length).toBeGreaterThan(0)
  })

  it('the fact check lists given facts that appear on no page', () => {
    const { missing } = factCheck(['Harbor Notes', 'Solo $6 a month'], BRIEF)
    const values = missing.map((item) => `${item.type}:${item.value}`)
    expect(values).toEqual(
      expect.arrayContaining([
        'price:$10',
        'date:March 2027',
        'url:harbornotes.app',
        'item:map pins',
      ]),
    )
    expect(values).not.toContain('price:$6')
  })

  it('the fact check matches values, not spellings, and skips page counters', () => {
    const { notInBrief, missing } = factCheck(
      [
        '02 / 06\nTeam: 10 dollars, $6 for Solo\nBeta from Mar 2027 on harbornotes.app',
        'Offline sync\nMap pins\nShared logs',
      ],
      BRIEF,
    )
    expect(notInBrief).toEqual([])
    expect(missing).toEqual([])
  })

  it('badness counts a missing fact twice', () => {
    expect(
      reviewMeasures({
        errors: 2,
        facts: {
          notInBrief: [{ page: 0, type: 'number', value: '5', context: '5' }],
          missing: [{ type: 'price', value: '$1' }],
        },
      }),
    ).toEqual({ errors: 2, notInBrief: 1, missing: 1, badness: 5 })
  })

  it('the lower total badness is kept, whatever the errors', () => {
    // blind round 23, NEWREV2: the fixes removed 16 invented facts and added one error
    const draft = { errors: 1, notInBrief: 16, missing: 0, badness: 17 }
    const fixed = { errors: 2, notInBrief: 0, missing: 0, badness: 2 }
    expect(keepFixes(draft, fixed)).toBe(true)
    expect(keepFixes(draft, fixed, 'before')).toBe(true)
    expect(keepFixes(fixed, draft, 'after')).toBe(false)
  })

  it('the vision preference decides only on equal badness', () => {
    const a = { errors: 1, notInBrief: 0, missing: 0, badness: 1 }
    const b = { errors: 0, notInBrief: 1, missing: 0, badness: 1 }
    expect(keepFixes(a, b, 'after')).toBe(true)
    expect(keepFixes(a, b, 'before')).toBe(false)
    // without a preference the earlier version stays
    expect(keepFixes(a, b)).toBe(false)
  })

  // template scan 2026-11-09: 2,823 of 2,881 leftovers were Spanish and Portuguese "todo"
  it('the leftover pattern passes "todo" in Spanish and Portuguese and in capitals, and flags a TODO note', () => {
    for (const content of [
      '¿Todo listo para empezar a crear?',
      'Un paseo para olerlo todo.',
      'Conoce el método',
      'O método',
      'TODO EL DÍA\nDibujo en vivo, firmas y mesas',
      'SUELTA TODO.\nTOMA TÉ.',
      'Réinsertion photos',
    ])
      expect(leftoverIn(content), content).toBeUndefined()
    expect(leftoverIn('TODO: confirm the venue')).toBe('TODO')
    expect(leftoverIn('Venue TBD, see the brief')).toBe('TBD')
    expect(leftoverIn('Insert approved adult photos here')).toMatch(/Insert/)
  })

  it('the leftover pattern flags notes to the maker and passes a frame label that names its content', () => {
    for (const note of [
      'Insert photo of the app in the field',
      'PICTURE FRAME',
      'Add image here',
      'Image placeholder',
      'Generate: a researcher at the tide line',
      'Lorem ipsum dolor',
      'Photo goes here',
      '{{product}}',
    ])
      expect(LEFTOVER_TEXT.test(note), note).toBe(true)
    for (const label of [
      'Harbor Notes on a phone in the field',
      'Add photos and map pins to every note',
      'Pictures sync when you are back online',
      'Join the beta',
    ])
      expect(LEFTOVER_TEXT.test(label), label).toBe(false)
  })
})
