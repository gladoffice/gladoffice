// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import { describe, test } from 'vitest'
import { boxProblems, breakKind, overlapProblems } from './text-breaks-core.mjs'

describe('breakKind: what a line break between two characters of one unspaced run breaks', () => {
  test('inside a number', () => {
    // mama-pwani p3: "1,284,000" wraps as "1,284,00" / "0"
    assert.equal(breakKind('0', '0'), 'number')
    assert.equal(breakKind(',', '2'), 'number')
    assert.equal(breakKind('2', '%'), 'number')
    assert.equal(breakKind('9', '٣'), 'number')
  })
  test('inside a word of a script that spaces its words', () => {
    assert.equal(breakKind('e', 'r'), 'word')
    assert.equal(breakKind('é', 'z'), 'word')
    assert.equal(breakKind('ж', 'а'), 'word')
  })
  test('where a line may break: after a hyphen, a dash or a slash, and in unspaced scripts', () => {
    assert.equal(breakKind('-', 'k'), undefined)
    assert.equal(breakKind('–', '5'), undefined)
    assert.equal(breakKind('/', 'a'), undefined)
    assert.equal(breakKind('中', '文'), undefined)
    assert.equal(breakKind('カ', 'ナ'), undefined)
    assert.equal(breakKind('한', '1'), undefined)
    assert.equal(breakKind('ก', 'ข'), undefined)
    // CJK punctuation joins a digit with no space either side: a sentence breaks there
    assert.equal(breakKind('，', '1'), undefined)
    assert.equal(breakKind('、', '3'), undefined)
    assert.equal(breakKind('9', '％'), undefined)
  })
  test('punctuation with no digit or letter pair breaks nothing', () => {
    assert.equal(breakKind('d', '.'), undefined)
    assert.equal(breakKind('.', '.'), undefined)
    assert.equal(breakKind('(', 'a'), undefined)
  })
})

describe('boxProblems: one text as the page rendered it', () => {
  const ok = { breaks: [], contentH: 60, boxH: 60, scrollW: 200, clientW: 200, auto: false }

  test('a text that fits has no problem', () => {
    assert.deepEqual(boxProblems(ok), [])
  })
  test('a break inside a number and one inside a word are two findings', () => {
    const got = boxProblems({
      ...ok,
      breaks: [
        { before: '0', after: '0', token: '1,284,000' },
        { before: 'm', after: 'a', token: 'Immunisation' },
      ],
    })
    assert.deepEqual(
      got.map((p) => p.kind),
      ['breaks-number', 'breaks-word'],
    )
    assert.match(got[0].detail, /1,284,000/)
  })
  test('a break the line may take, and one token twice, count once or never', () => {
    const got = boxProblems({
      ...ok,
      breaks: [
        { before: '-', after: 'k', token: 'well-known' },
        { before: '中', after: '文', token: '中文' },
        { before: '1', after: '2', token: '2026' },
        { before: '2', after: '0', token: '2026' },
      ],
    })
    assert.deepEqual(
      got.map((p) => p.kind),
      ['breaks-number'],
    )
  })
  test('ink past a fixed box overflows it by a tenth of its height or more, not less', () => {
    assert.equal(boxProblems({ ...ok, inkBelow: 5 }).length, 0)
    assert.equal(boxProblems({ ...ok, inkBelow: -3, inkAbove: 1 }).length, 0)
    const got = boxProblems({ ...ok, inkBelow: 12 })
    assert.equal(got.length, 1)
    assert.equal(got[0].kind, 'overflows-box')
    assert.match(got[0].detail, /12 px past a box of 60 px/)
    assert.equal(boxProblems({ ...ok, inkAbove: 9 }).length, 1)
  })
  test('lines with a content area taller than the line box show nothing: only the ink counts', () => {
    // a nav label set at 1.16: its content area is 22 px in a 17 px box, its ink inside it
    const nav = { ...ok, boxH: 17, contentH: 22, inkBelow: -1, inkAbove: -2 }
    assert.deepEqual(boxProblems(nav), [])
  })
  test('an auto-height box grows with its text: shorter by a tenth is fine, by more is a stored box that is stale', () => {
    assert.equal(boxProblems({ ...ok, auto: true, contentH: 66 }).length, 0)
    const got = boxProblems({ ...ok, auto: true, contentH: 80 })
    assert.equal(got.length, 1)
    assert.equal(got[0].kind, 'grows-box')
    assert.match(got[0].detail, /80 px in a box of 60 px/)
  })
  test('a text that does not wrap overflows when its line is wider than the box', () => {
    const got = boxProblems({ ...ok, wraps: false, scrollW: 260 })
    assert.equal(got.length, 1)
    assert.equal(got[0].kind, 'overflows-box')
    assert.match(got[0].detail, /260 px wide/)
    // a taller box cannot fit a line that is too wide, also in a box that grows with its text
    assert.equal(
      boxProblems({ ...ok, auto: true, wraps: false, scrollW: 260 })[0]?.kind,
      'overflows-box',
    )
    // a wrapping text is not judged by its width (the lines fold)
    assert.deepEqual(boxProblems({ ...ok, scrollW: 260 }), [])
  })
})

describe('overlapProblems: where the ink of two texts meets', () => {
  // an ink box is [top, bottom, left, right]
  const text = (id, words, lines, extra = {}) => ({
    id,
    text: words,
    opacity: 1,
    turn: 0,
    lines,
    ...extra,
  })

  test('two lines that share a stretch of ink are reported on both texts, once each', () => {
    const got = overlapProblems([
      text('a', 'Total saved', [[100, 140, 0, 300]]),
      text('b', 'Members', [[120, 160, 200, 400]]),
    ])
    assert.deepEqual(
      got.map((p) => [p.id, p.with]),
      [
        ['a', 'b'],
        ['b', 'a'],
      ],
    )
    assert.ok(got.every((p) => p.kind === 'overlaps-text'))
  })
  test('with a gap asked for, ink that is closer than the gap or overlaps by a sliver counts', () => {
    const above = text('a', 'Title', [[100, 140, 0, 300]])
    // 25 % overlap: below the scan's 30 %
    const sliver = text('b', 'Sub', [[130, 170, 0, 300]])
    assert.deepEqual(overlapProblems([above, sliver]), [])
    assert.equal(overlapProblems([above, sliver], 4).length, 2)
    // 3 px clear of it
    const near = text('c', 'Sub', [[143, 170, 0, 300]])
    assert.equal(overlapProblems([above, near], 4).length, 2)
    assert.deepEqual(overlapProblems([above, near], 2), [])
    // side by side never counts
    assert.deepEqual(overlapProblems([above, text('d', 'Side', [[100, 140, 320, 500]])], 4), [])
  })
  test('a pair the design accepts is left out, whichever way it is listed; other pairs stay', () => {
    const texts = [
      text('amp', '&', [[100, 300, 0, 300]]),
      text('title', 'Atelier', [[150, 200, 20, 280]]),
      text('body', 'Notes', [[220, 260, 20, 280]]),
    ]
    assert.equal(overlapProblems(texts).length, 4)
    const left = overlapProblems(texts, null, [['title', 'amp']])
    assert.deepEqual(
      left.map((p) => [p.id, p.with]),
      [
        ['amp', 'body'],
        ['body', 'amp'],
      ],
    )
    // a clearance check of a repair leaves the accepted pair out too
    assert.equal(
      overlapProblems(texts, 4, [
        ['amp', 'title'],
        ['amp', 'body'],
      ]).length,
      0,
    )
  })
  test('a near miss does not count: side by side, touching, or a sliver of height', () => {
    assert.deepEqual(
      overlapProblems([
        text('a', 'Left', [[100, 140, 0, 200]]),
        text('b', 'Right', [[100, 140, 201, 400]]),
      ]),
      [],
    )
    assert.deepEqual(
      overlapProblems([
        text('a', 'Upper', [[100, 140, 0, 300]]),
        text('b', 'Lower', [[138, 178, 0, 300]]),
      ]),
      [],
    )
  })
  test('a copy of the same text (a shadow, an echo), a faint text and a turned one are left out', () => {
    const lines = [[100, 140, 0, 300]]
    assert.deepEqual(overlapProblems([text('a', 'Echo', lines), text('b', ' echo ', lines)]), [])
    assert.deepEqual(
      overlapProblems([text('a', 'Title', lines), text('b', 'Ghost', lines, { opacity: 0.2 })]),
      [],
    )
    assert.deepEqual(
      overlapProblems([text('a', 'Title', lines), text('b', 'Stamp', lines, { turn: -12 })]),
      [],
    )
  })
  test('the second line of a text meeting the first line of another counts', () => {
    const got = overlapProblems([
      text('a', 'Two lines', [
        [100, 140, 0, 300],
        [140, 180, 0, 300],
      ]),
      text('b', 'Below', [[150, 190, 50, 250]]),
    ])
    assert.equal(got.length, 2)
  })
})
