// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { fallbackFamilies, fallbackRuns, fontStack } from '../src/fallback'
import { HOSTED } from '../src/hosted'
import { FALLBACK_ORDER, SCRIPTS, coversText } from '../src/scripts.mjs'

describe('script fallback', () => {
  it('a run the element’s font cannot draw falls back to the hosted font for its script', () => {
    expect(fallbackRuns('Noto Sans SC', '多哈滨海路١٤号')).toEqual([
      { text: '多哈滨海路', family: 'Noto Sans SC' },
      { text: '١٤', family: 'Noto Sans Arabic' },
      { text: '号', family: 'Noto Sans SC' },
    ])
    // spaces and shared punctuation stay in the family; Thai marks go with their letter
    expect(fallbackRuns('Noto Sans SC', '14:30·มล แสงทอง老师')).toEqual([
      { text: '14:30·', family: 'Noto Sans SC' },
      { text: 'มล', family: 'Noto Sans Thai' },
      { text: ' ', family: 'Noto Sans SC' },
      { text: 'แสงทอง', family: 'Noto Sans Thai' },
      { text: '老师', family: 'Noto Sans SC' },
    ])
    // the Arabic comma, which other scripts share
    expect(fallbackRuns('Inter', 'نعم، لا')[0]).toEqual({
      text: 'نعم،',
      family: 'Noto Sans Arabic',
    })
    // the baht sign, which Unicode counts to no script, and an apostrophe Hindi shares with Latin
    expect(fallbackRuns('Inter', '฿500')[0]).toEqual({ text: '฿', family: 'Noto Sans Thai' })
    expect(fallbackRuns('Inter', 'обʼєкт')).toEqual([{ text: 'обʼєкт', family: 'Inter' }])
    // the danda goes with Hindi, and with Bengali stays in the Bengali family
    expect(fallbackRuns('Inter', 'नमस्ते।')).toEqual([
      { text: 'नमस्ते।', family: 'Noto Sans Devanagari' },
    ])
    expect(fallbackRuns('Noto Sans Bengali', 'নমস্কার।')).toEqual([
      { text: 'নমস্কার।', family: 'Noto Sans Bengali' },
    ])
    // digits, brackets and Latin words between a text and its sign change nothing
    for (const text of ['شارع 12، الرياض', 'هل (نعم)؟', 'من ABC؟', '2024؟', '؟'])
      expect(fallbackRuns('Inter', text).find((r) => /[،؟]/.test(r.text))?.family, text).toBe(
        'Noto Sans Arabic',
      )
    expect(fallbackRuns('Inter', 'साल 2024।').at(-1)?.family).toBe('Noto Sans Devanagari')
    expect(fallbackFamilies('Noto Sans Bengali', 'সাল (ABC) 2024।')).toEqual([])
    // neither sign makes a family lack a script (the templates' check)
    expect(coversText(['latin'], '฿500')).toBe(true)
    expect(coversText(['bengali'], 'নমস্কার।')).toBe(true)
    // an Arabic vowel sign (a combining mark of no script) stays with its letter
    expect(fallbackRuns('Noto Serif SC', 'كَتَبَ')).toEqual([
      { text: 'كَتَبَ', family: 'Noto Sans Arabic' },
    ])
    expect(fallbackRuns('Noto Sans SC', 'Δ-7梯田')).toEqual([
      { text: 'Δ', family: 'Noto Sans' },
      { text: '-7梯田', family: 'Noto Sans SC' },
    ])
    expect(fallbackRuns('Playfair Display', 'Spring 春')).toEqual([
      { text: 'Spring ', family: 'Playfair Display' },
      { text: '春', family: 'Noto Sans SC' },
    ])
    // a family that draws the script keeps it
    expect(fallbackRuns('Noto Sans Arabic', 'دبي ٢٠٢٦')).toEqual([
      { text: 'دبي ٢٠٢٦', family: 'Noto Sans Arabic' },
    ])
    // a family that is not a GladOffice font has no known coverage: the system decides
    expect(fallbackRuns('Calibri', 'دبي 春')).toEqual([{ text: 'دبي 春', family: 'Calibri' }])
  })

  it('the fallbacks a text needs, in stack order', () => {
    expect(fallbackFamilies('Noto Sans SC', 'Δ ك ข 가 ॐ')).toEqual([
      'Noto Sans',
      'Noto Sans Arabic',
      'Noto Sans Thai',
      'Noto Sans Devanagari',
      'Noto Sans KR',
    ])
    expect(fallbackFamilies('Noto Sans SC', '春季集市 2026')).toEqual([])
    expect(fallbackFamilies('Calibri', 'ك')).toEqual([])
  })

  it('every fallback is hosted, draws its script and has a place in the stack', () => {
    for (const script of SCRIPTS) {
      const info = HOSTED[script.fallback]
      expect(info, script.fallback).toBeDefined()
      expect(
        script.tags.some((t) => info!.subsets.includes(t)),
        script.name,
      ).toBe(true)
      expect(FALLBACK_ORDER).toContain(script.fallback)
    }
    expect(coversText(HOSTED['Noto Sans SC']!.subsets, '春 ك')).toBe(false)
    expect(new Set(FALLBACK_ORDER).size).toBe(new Set(SCRIPTS.map((s) => s.fallback)).size)
  })

  it('a GladOffice family’s font-family list names the fallbacks; others keep the system’s', () => {
    expect(fontStack('Noto Sans SC')).toBe(
      "'Noto Sans SC', 'Noto Sans', 'Noto Sans Arabic', 'Heebo', 'Noto Sans Thai', " +
        "'Noto Sans Devanagari', 'Noto Sans JP', 'Noto Sans KR', sans-serif",
    )
    expect(fontStack('Calibri')).toBe("'Calibri', sans-serif")
    // an apostrophe in a name does not end it
    expect(fontStack("Hoefler Text's")).toBe("'Hoefler Text\\'s', sans-serif")
  })
})
