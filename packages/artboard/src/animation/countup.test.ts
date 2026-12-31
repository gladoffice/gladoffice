// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { countFrame, countStepFrames, countToken, countUpAt, countUpFrames } from './countup'

describe('count up', () => {
  it("count-up keeps the number's prefix, suffix, separators and decimals", () => {
    expect(countUpAt('$3.2M', 0)).toBe('$0.0M')
    expect(countUpAt('12.5%', 0.5)).toMatch(/^\d{1,2}\.\d%$/)
    expect(countUpAt('1,234', 0)).toBe('0')
    expect(countUpAt('1,234', 0.999)).toMatch(/^1,2\d\d$/)
    expect(countUpAt('1 234 567 people', 0.9999)).toMatch(/^1 234 5\d\d people$/)
    expect(countUpAt('12,34,567', 0.99999)).toMatch(/^12,34,5\d\d$/)
    expect(countUpAt('+48', 0)).toBe('+0')
    expect(countUpAt('3.5×', 0)).toBe('0.0×')
    expect(countUpAt('48 ha', 0.5)).toMatch(/^\d\d ha$/)
    // a decimal comma stays a comma
    expect(countUpAt('12,5 %', 0)).toBe('0,0 %')
    expect(countUpAt('1.234.567,8', 0.99999)).toMatch(/^1\.234\.56\d,\d$/)
    // only the first number counts
    expect(countUpAt('3 of 5', 0)).toBe('0 of 5')
  })

  it('count-up keeps non-Latin digits in their script', () => {
    expect(countUpAt('٤٨٪', 0)).toBe('٠٪')
    expect(countUpAt('٤٨٪', 0.5)).toMatch(/^[٠-٩]{1,2}٪$/)
    expect(countUpAt('१,२००', 0.99999)).toMatch(/^१,[०-९]{3}$/)
    expect(countUpAt('๒๕', 0)).toBe('๐')
    expect(countUpAt('１２０', 0)).toBe('０')
  })

  it('count-up never counts years, dates, times, phone numbers, versions or ranges', () => {
    for (const text of [
      '2026',
      'Since 1998',
      '2019–2026',
      '10-20',
      '14/11/2026',
      '2026-11-14',
      '14 Nov',
      '10:30',
      '+1 (555) 123-4567',
      '555 123 4567',
      'v2.0',
      '1.2.3',
      '3rd',
      '#1',
      '24/7',
      'A sentence that is much longer than any figure, with 48 in it',
      'no number',
    ])
      expect(countToken(text), text).toBeNull()
    for (const text of ['1,900 t', '$2026', '2026%', '48 ha', '112', '0.5', '-12'])
      expect(countToken(text), text).not.toBeNull()
  })

  it('count-up is a function of time and ends on the original text', () => {
    for (const text of ['$3.2M', '1,234', '٤٨٪', '12,34,567', '+48', '6.2 km'])
      expect(countUpAt(text, 1)).toBe(text)
    // the same time gives the same text
    expect(countUpAt('1,900 t', 0.37)).toBe(countUpAt('1,900 t', 0.37))
    // eased out: past half the value at a third of the time, and never going back
    const v = (t: number) => Number(countUpAt('1000', t).replace(/\D/g, ''))
    expect(v(1 / 3)).toBeGreaterThan(500)
    let last = -1
    for (let t = 0; t <= 1; t += 0.05) {
      expect(v(t)).toBeGreaterThanOrEqual(last)
      last = v(t)
    }
    // a frame per 1/60 s, the last one the number as written
    const frames = countUpFrames('1,900 t', 1200)!
    expect(frames.number).toBe('1,900')
    expect(frames.frames.length).toBe(73)
    expect(frames.frames[0]).toBe('0')
    expect(frames.frames.at(-1)).toBe('1,900')
    expect(countUpFrames('2026', 1200)).toBeNull()
  })

  it('count-up shows its list of texts in equal parts, then its own text', () => {
    const list = (kf: string) => countStepFrames('−5 €', { duration: 1000, params: { kf } })
    const count = list('["12 €","3 €","0 €","−2 €"]')!
    const shown = [0, 260, 510, 760, 1000].map((t) => countFrame(count, t, 1000))
    expect(shown).toEqual(['12 €', '3 €', '0 €', '−2 €', '−5 €'])
    // a damaged list plays nothing
    for (const kf of ['', '{}', '[1]', '[']) expect(list(kf), kf).toBeNull()
  })
})
