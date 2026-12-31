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
import { simplify } from '../src/g2p/zh/traditional'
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

  it.skipIf(!present).each([
    ['他還[得]重新包裝。', 'ㄉㄟ3'],
    ['我是來[還]您圍巾的。', 'ㄏ万2'],
    ['他在銀[行]上班。', 'ㄏㄤ2'],
    ['她喜歡聽音[樂]。', '月4'],
    ['孩子[長]大了。', 'ㄓㄤ3'],
    ['這塊餅[乾]很好吃。', 'ㄍㄢ1'],
    ['要扭轉[乾]坤。', 'ㄑ言2'],
    ['乾隆皇帝喝[乾]了這杯茶。', 'ㄍㄢ1'],
    ['這是他的[著]作。', 'ㄓㄨ4'],
    ['清朝[著]名詩人的作品。', 'ㄓㄨ4'],
    ['門開[著]，燈亮了。', 'ㄓㄜ5'],
    ['他看[著]書睡了。', 'ㄓㄜ5'],
    ['我睡不[著]。', 'ㄓㄠ2'],
    ['他[瞭]解這個問題。', 'ㄌ要2'],
    ['衣服太[髒]了。', 'ㄗㄤ1'],
    ['院子裡有三[隻]貓。', 'ㄓ十1'],
    ['這本名[著]重新出版了。', 'ㄓㄨ4'],
    ['他[著]重說明這一點。', 'ㄓ我2'],
    ['这本专[著]在臺灣出版。', 'ㄓㄨ4'],
    ['效果显[著]，臺灣也一樣。', 'ㄓㄨ4'],
    ['魯迅[著]。', 'ㄓㄨ4'],
    ['這本書由兩人合[著]。', 'ㄓㄨ4'],
    ['市長[籲]大家注意安全。', 'ㄩ4'],
    ['她喝了一杯[蔘]茶。', 'ㄕㄣ1'],
    // zhi3, a tone 2 before the tone 3 of the next note
    ['宮商角[徵]羽。', 'ㄓ十2'],
    ['他吃了葡萄[乾]。', 'ㄍㄢ1'],
    ['盒子裡有[乾]冰。', 'ㄍㄢ1'],
    ['[乾]冰很冷。', 'ㄍㄢ1'],
    ['那是一家[乾]洗店。', 'ㄍㄢ1'],
    ['外面正下[著]大雨。', 'ㄓㄜ5'],
    ['銀[\ufa08]在前面。', 'ㄏㄤ2'],
  ])('a Traditional text gets the words and rules of the Simplified one: %s', (sentence, want) => {
    expect(read(sentence)).toBe(want)
  })

  it.skipIf(!present)('a Traditional text keeps its own characters and places in the words', () => {
    const text = '銀行2026年還了3.5億元。'
    const words = zhG2P(text, data!, () => [])
    const places = words.map((word) => [word.text, word.start, word.end])
    expect(places).toContainEqual(['銀行', 0, 2])
    expect(places).toContainEqual(['還', 7, 8])
    expect(places).toContainEqual(['億元', 12, 14])
  })

  it.skipIf(!present)('a Simplified text is looked up as it is written', () => {
    const texts = Object.values(readings).flatMap((byReading) => Object.values(byReading).flat())
    for (const text of [
      ...texts,
      '这本名著重新出版了。',
      '张三著重庆史，李亮著。',
      '他正在看著作，也写著名诗人。',
      '乾隆年间的著名著作',
      '徐乾学著',
      '文徵明登上瞭望塔',
      '慰藉',
      '哪吒彷徨',
    ])
      expect(simplify(text, data!)).toEqual({ text, readings: new Map() })
  })
})
