// SPDX-License-Identifier: Apache-2.0
// docs/spec/ai.md, Design review: the measured fact check and the badness of a version.
import { describe, expect, it } from 'vitest'
import {
  LEFTOVER_TEXT,
  factCheck,
  keepFixes,
  leftoverIn,
  reviewErrors,
  reviewMeasures,
} from './design-review'

const BRIEF =
  'A launch deck for Harbor Notes, a field notebook app. Pricing: Solo $6 a month, Team $10 a month. Public beta opens March 2027 at harbornotes.app. Features (offline sync, map pins, shared logs).'

describe('claims the user never made', () => {
  const claims = (page: string, given: string) =>
    factCheck([page], given)
      .notInBrief.filter((i) => i.type === 'claim')
      .map((i) => i.value)

  it('lists a claim the brief does not make, in English and Chinese', () => {
    expect(claims('Winter sale\nIn store and online', 'A poster for our winter sale')).toEqual([
      'in store',
      'online',
    ])
    expect(claims('冬季特卖\n店内和线上同步', '做一张冬季特卖海报')).toEqual(['店内', '线上'])
    expect(claims('Award-winning organic coffee', 'A poster for my coffee bar')).toEqual([
      'award-winning',
      'organic',
    ])
  })

  it('a claim the brief makes in other words or the other language stays', () => {
    expect(claims('In store and online', '海报：店内和线上都有')).toEqual([])
    expect(claims('Order online', 'Orders go through our website')).toEqual([])
    expect(claims('Nationwide delivery', 'We deliver worldwide')).toEqual([])
    expect(claims('Worldwide delivery', 'Nationwide delivery')).toEqual(['worldwide'])
    expect(claims('Handmade bowls', 'I make every bowl by hand')).toEqual([])
  })
})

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
    // "first 50" is one offer, not also a number
    expect(values.filter((v) => v.includes('50 teams') || v.endsWith(':50'))).toEqual([])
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
        'Slide 2 of 6\n02 / 06\nTeam: 10 dollars, $6 for Solo\nBeta from Mar 2027 on harbornotes.app',
        'Offline sync\nMap pins\nShared logs',
      ],
      BRIEF,
    )
    expect(notInBrief).toEqual([])
    expect(missing).toEqual([])
  })

  it('the fact check reads grouped thousands, decimal commas, spaced percents and trailing currencies', () => {
    const brief =
      'Our results for the year (revenue €1,250,000, growth 12.5%, 3,400 users, 2,140 items, 9 cities)'
    const { notInBrief, missing } = factCheck(
      [
        'Receita de 1 250 000 €\ncrescimento de 12,5 %\n3.400 utilizadores com a app\n2\u202f140 itens em 9 cidades',
      ],
      brief,
    )
    expect(notInBrief).toEqual([])
    // another language: phrase items are skipped, their numbers are found
    expect(missing).toEqual([])
    for (const page of ["2'140 items", '2’140 items', '2 140 items', '2140 items'])
      expect(factCheck([page], 'Totals (2,140 items)').notInBrief, page).toEqual([])
    // without a convention in the text, "2,140" may be either reading
    expect(factCheck(['2.14 t'], 'We moved 2,140 t.').notInBrief).toEqual([])
    // a text with a decimal point reads "2,140" as two thousand one hundred and forty
    expect(
      factCheck(['2.14 t'], 'We moved 2,140 t and 11.3 t.').notInBrief.map((i) => i.value),
    ).toEqual(['2.14 t'])
    // a page with decimal commas reads "45.000" as forty-five thousand
    expect(factCheck(['11,3 t\n€45.000'], 'We moved 11.3 t; we ask €45,000.')).toEqual({
      notInBrief: [],
      missing: [],
    })
  })

  it('the fact check keeps a number with a thousands comma in one brief item', () => {
    const { missing } = factCheck(
      ['Lots of items repaired'],
      'Our year (2,140 items repaired, 320 volunteers)',
    )
    expect(missing.map((m) => m.value)).toEqual(['2,140 items repaired', '320 volunteers'])
    // a number right after a word and a space is still a number of the brief
    expect(factCheck(['9 parishes'], 'once a month in 9 parishes').notInBrief).toEqual([])
  })

  it('the fact check of a page in another language compares only language-independent facts', () => {
    const brief =
      "A deck for 'Lanterna' with our results (volunteers repair small appliances, 320 volunteers, a 68% success rate). Contact ola@lanterna.app."
    const page =
      'Lanterna\nOs voluntários consertam electrodomésticos em Lisboa.\n320 voluntários\n68 % de sucesso\nola@lanterna.app'
    expect(factCheck([page], brief)).toEqual({ notInBrief: [], missing: [] })
    // a given number left out is still missing, an invented one still listed
    const { notInBrief, missing } = factCheck(
      [
        'Lanterna\nOs voluntários consertam electrodomésticos para 1 500 famílias em Lisboa.\n68 % de sucesso\nola@lanterna.app',
      ],
      brief,
    )
    expect(missing).toEqual([{ type: 'item', value: '320 volunteers' }])
    expect(notInBrief.map((i) => i.value)).toEqual(['1 500'])
    // in the brief's own language, a phrase item left out is still missing
    expect(
      factCheck(['Lanterna\n320 volunteers\n68% success rate\nola@lanterna.app'], brief).missing,
    ).toEqual([{ type: 'item', value: 'volunteers repair small appliances' }])
  })

  it('the fact check of the repair brief finds nothing on a faithful English or Portuguese deck and still catches invented facts', () => {
    // design bench round 27: brief-repair.txt; OURS1 in English, OURS2 and OURS3 in Portuguese
    const brief =
      "Create a 6-slide deck for 'Lanterna', a network of neighbourhood repair cafés in Lisbon, presenting its 2026 results to the city council. Slides: title; what we do (volunteers repair small appliances, clothes and bikes for free, one Saturday a month in 9 parishes); 2026 in numbers (2,140 items repaired, a 68% success rate, 11.3 tonnes kept out of landfill, 320 volunteers); what people brought (small appliances 41%, clothes 27%, bikes 18%, electronics 14%); our ask (a permanent workshop in Marvila and €45,000 for tools and insurance in 2027); and contact at ola@lanterna.example."
    const english = [
      'Lanterna\n\nNeighbourhood repair cafés in Lisbon\n\n2026 results for the Câmara Municipal de Lisboa',
      'Free repairs, one Saturday a month\n\n9 parishes across Lisbon\n\nSmall appliances\nfree\nClothes\nfree\nBikes\nfree\n\nAll work by volunteers\n\nVolunteers repairing at a Saturday session',
      '2,140\nitems repaired in 2026\n2026 in numbers\n68%\nrepair success rate\n11.3 t\nkept out of landfill\n320\nvolunteers',
      'What people brought\n\nShare of the 2,140 items repaired in 2026\n\nSmall appliances 41%\nClothes 27%\nBikes 18%\nElectronics 14%',
      'Our ask\nA permanent workshop\nin Marvila\n\n€45,000 for tools and insurance in 2027\n\n€45,000\nfor tools and insurance, 2027',
      'Contact\nola@lanterna.example\n\nWrite to us about the 2027 workshop',
    ]
    const portuguese = [
      'Resultados 2026, Câmara Municipal de Lisboa\nLANTERNA\n\nRede de cafés de reparação em Lisboa\n\n2026',
      'O que fazemos\n\nVoluntários consertam pequenos electrodomésticos, roupa e bicicletas, de graça, numa manhã de sábado por mês, em nove freguesias de Lisboa.\n\nElectrodomésticos\nRoupa\nBicicletas\nDe graça\ntodas as sessões\n9\nfreguesias\n1 sábado\npor mês\nSessão de reparação, freguesia de Arroios, sábado de manhã\nGRÁTIS',
      '2026 em números\n2 140\nitens consertados\n68%\ntaxa de sucesso\n11,3 t\nfora do aterro\n320\nvoluntários',
      'O que as pessoas trouxeram\nPequenos electrodomésticos\n41%\nRoupa\n27%\nBicicletas\n18%\nElectrónica\n14%',
      'O que pedimos à câmara\nOficina permanente\nMARVILA\n€45 000\n\npara ferramentas e seguros em 2027\n\n2027',
      'Fale connosco\nola@lanterna.example\n\nLanterna, Lisboa',
    ]
    const otherPortuguese = [...portuguese]
    otherPortuguese[4] =
      'O que pedimos\nUm espaço permanente na Marvila\n\n45 000 € para ferramentas\ne seguros em 2027'
    for (const deck of [english, portuguese, otherPortuguese])
      expect(factCheck(deck, brief)).toEqual({ notInBrief: [], missing: [] })

    const invented = (deck: string[], page: number, from: string, to: string) =>
      deck.map((text, i) => (i === page ? text.replace(from, to) : text))
    // English: an invented number and a left-out one
    let facts = factCheck(invented(english, 2, '320\nvolunteers', '1,200 families\nserved'), brief)
    expect(facts.notInBrief.map((i) => i.value)).toEqual(['1,200'])
    expect(facts.missing).toEqual([{ type: 'item', value: '320 volunteers' }])
    // Portuguese: the same
    facts = factCheck(invented(portuguese, 2, '320\nvoluntários', '1 200\nfamílias'), brief)
    expect(facts.notInBrief.map((i) => i.value)).toEqual(['1 200'])
    expect(facts.missing).toEqual([{ type: 'item', value: '320 volunteers' }])
    // a changed price is listed and the given one missing
    facts = factCheck(invented(portuguese, 4, '€45 000', '€54 000'), brief)
    expect(facts.notInBrief.map((i) => i.value)).toEqual(['€54 000'])
    expect(facts.missing).toEqual([{ type: 'price', value: '€45,000' }])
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

  // models listed a text overlap in their Review line and left it (2026-11-05): a warning-level
  // overlap is still text running into text
  it('an overlap warning counts as an error in the badness', () => {
    expect(
      reviewErrors([
        { check: 'overlap', severity: 'warn' },
        { check: 'overlap', severity: 'error' },
        { check: 'contrast', severity: 'error' },
        { check: 'uneven-gaps', severity: 'warn' },
      ]),
    ).toBe(3)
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
      'قِTODO: confirm the venue',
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
