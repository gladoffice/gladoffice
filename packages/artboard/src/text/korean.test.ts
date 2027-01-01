// SPDX-License-Identifier: Apache-2.0
// Every measurer breaks Korean between words (docs/spec/agent-editors.md, CJK line breaking).
import { expect, it } from 'vitest'
import { layoutText } from '../agent/critic-base'
import { estimateLayouter } from '../agent/critic-layouter'
import { estimateMeasurer, textLayout, wordsFit } from '../keep/fit'
import { createText } from '../utils/factory'

// 20 px a character, 12 px a space: five characters and a space fit 120 px, a sixth does not
const box = (text: string, width = 120) => createText({ text, width, fontSize: 20 })
const lines = (text: string, width?: number) =>
  layoutText(box(text, width), estimateLayouter).paras.flatMap((p) =>
    p.lines.map((l) => l.trimEnd()),
  )

it('the estimates keep Korean words whole', () => {
  const text = '새로운 계절의 시작입니다'
  expect(lines(text)).toEqual(['새로운', '계절의', '시작입니다'])
  expect(textLayout(box(text), estimateMeasurer).lines).toBe(3)
})

it('a Korean word wider than its box breaks at its letters', () => {
  expect(lines('서울특별시', 80)).toEqual(['서울특별', '시'])
  expect(textLayout(box('서울특별시', 80), estimateMeasurer).lines).toBe(2)
})

it('a word goes on across runs of another style', () => {
  const el = {
    ...box('오늘 서울특별시', 100),
    paragraphs: [{ runs: [{ text: '오늘 서울' }, { text: '특별시', fontWeight: 700 }] }],
  }
  expect(layoutText(el, estimateLayouter).paras[0]!.lines).toEqual(['오늘 ', '서울특별시'])
  expect(textLayout(el, estimateMeasurer).lines).toBe(2)
})

it('the estimates still break Chinese and Japanese between characters', () => {
  expect(lines('新的季节现在开始')).toEqual(['新的季节现在', '开始'])
  expect(lines('あたらしい季節')).toEqual(['あたらしい季', '節'])
})

it('a Korean word wider than its box does not fit', () => {
  expect(wordsFit(box('시작입니다'), estimateMeasurer)).toBe(true)
  expect(wordsFit(box('시작입니다', 80), estimateMeasurer)).toBe(false)
  expect(wordsFit(box('新的季节开始', 80), estimateMeasurer)).toBe(true)
})
