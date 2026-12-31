// SPDX-License-Identifier: Apache-2.0
/**
 * Characters with several readings (docs/spec/tts.md, 3), on the robot voice's small data, which
 * is in the repository, and on the pack's data where it is present.
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadZhData, zhG2P } from '../src/g2p/zh'
import small from '../src/robot/data/zh.json'

const here = dirname(fileURLToPath(import.meta.url))
const { readings } = JSON.parse(
  readFileSync(join(here, 'fixtures/g2p-zh-polyphones.json'), 'utf8'),
) as { readings: Record<string, Record<string, string[]>> }

const file = (name: string) => join(here, '../files/zh', name)
const sources = {
  'small data': () => ({
    dict: small.dict,
    phrases: small.phrases,
    chars: small.chars
      .split('\n')
      .flatMap((line) => {
        const [all = '', reading] = line.split('\t')
        return [...all].map((char) => `${char}\t${reading}`)
      })
      .join('\n'),
  }),
  pack: () => ({
    dict: readFileSync(file('dict.txt')),
    phrases: readFileSync(file('phrases.txt')),
    chars: readFileSync(file('chars.txt')),
  }),
}

describe.each(['small data', 'pack'] as const)('Chinese polyphones, %s', (name) => {
  const present = name === 'small data' || existsSync(file('dict.txt'))
  const data = present ? loadZhData(sources[name]()) : undefined

  /** the symbols of the character in [brackets], or of the only `char` */
  const read = (sentence: string, char = '[') => {
    const text = sentence.replace(/[[\]]/g, '')
    const at = sentence.indexOf(sentence.includes('[') ? '[' : char)
    const word = zhG2P(text, data!, () => []).find((w) => w.start <= at && at < w.end)!
    return word.phonemes.match(/\D+\d/g)?.[at - word.start]
  }

  /** sentences of one half that read otherwise; a tone 3 may have become a tone 2 (sandhi) */
  const misread = (half: 0 | 1) => {
    const wrong: string[] = []
    for (const [char, byReading] of Object.entries(readings))
      for (const [want, sentences] of Object.entries(byReading))
        sentences.forEach((sentence, i) => {
          if (i % 2 !== half) return
          if (!sentence.includes('['))
            expect(sentence.split(char), `${char} once in ${sentence}`).toHaveLength(2)
          const got = read(sentence, char)
          if (got !== want && got !== want.replace('3', '2')) wrong.push(sentence)
        })
    return wrong
  }

  it.skipIf(!present)('reads the tuned half, but for what is named here', () => {
    // you3 shi2 "sometimes" and shi2 cha1 "time difference": only the sense tells
    const open = ['两地有时差。']
    // the small data lacks some words
    if (name === 'small data') expect(misread(0).length).toBeLessThanOrEqual(3)
    else expect(misread(0)).toEqual(open)
  })

  it.skipIf(!present)('reads at least 291 of the 295 sentences of the other half', () => {
    expect(misread(1).length).toBeLessThanOrEqual(4)
  })

  it.skipIf(!present).each([
    ['颜色成片[地]铺开。', 'ㄉㄜ5'],
    ['声道[数]不变。', 'ㄕㄨ4'],
    ['双击可直接跳[转]。', 'ㄓ万3'],
    ['退货[量]下降了。', 'ㄌ阳4'],
    ['这是移[调]乐器。', 'ㄉ要4'],
    ['山顶有斯德[教]圣火。', 'ㄐ要4'],
    ['他买[了]却没拆开。', 'ㄌㄜ5'],
    ['裁[得]紧一些。', 'ㄉㄜ5'],
    ['箭头落在地上，花瓣[落]在水里。', 'ㄌ我4'],
    ['我还不清楚，他[还]不清楚。', 'ㄏㄞ2'],
  ])('a rule leaves its neighbours alone: %s', (sentence, want) => {
    expect(read(sentence)).toBe(want)
  })

  it.skipIf(!present)('a Traditional text gets the rules whose characters are the same', () => {
    expect(read('他還[得]重新包裝。')).toBe('ㄉㄟ3')
    expect(read('他[教]我數學。')).toBe('ㄐ要1')
    expect(read('我是來[還]您圍巾的。')).toBe('ㄏㄞ2')
  })
})
