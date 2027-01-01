// SPDX-License-Identifier: Apache-2.0
// Every measurer breaks Korean between words (docs/spec/agent-editors.md, CJK line breaking).
import { expect, it } from 'vitest'
import { layoutText } from '../agent/critic-base'
import { estimateLayouter } from '../agent/critic-layouter'
import { estimateMeasurer, textLayout, wordsFit } from '../keep/fit'
import { createText } from '../utils/factory'
import { linesOf } from '../video/data-film-kit'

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

/** a box whose one paragraph is in two weights */
const styled = (first: string, second: string, width: number) => ({
  ...box(first + second, width),
  paragraphs: [{ runs: [{ text: first }, { text: second, fontWeight: 700 }] }],
})

it('a word in two styles that is wider than its box breaks, in any script', () => {
  expect(textLayout(styled('100', 'kg', 48), estimateMeasurer).lines).toBe(2)
  expect(wordsFit(styled('서울', '특별시', 80), estimateMeasurer)).toBe(false)
  expect(wordsFit(styled('서울', '특별시', 100), estimateMeasurer)).toBe(true)
  expect(wordsFit(styled('서울-', 'metro 특별시', 80), estimateMeasurer)).toBe(true)
})

it('a chart film counts the lines of a Korean title by its words', () => {
  const title = '서울특별시의회 인천광역시의회 부산광역시의회'
  expect(linesOf(title, 100, 1250)).toBe(3)
  expect(linesOf(title.replaceAll(/[가-힣]/g, '市'), 100, 1250)).toBe(2)
})

it('a word goes on across runs of another style', () => {
  const el = styled('오늘 서울', '특별시', 100)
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
