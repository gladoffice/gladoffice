// SPDX-License-Identifier: Apache-2.0
/**
 * Traditional Chinese put into the Simplified characters of the dictionaries, one for one, for
 * the reading only (docs/spec/tts.md, 3).
 */
import type { Syllable } from './data'
import table from './traditional.json' with { type: 'json' }

const to = [...table.to, ...'你它佛背']
const SIMPLE = new Map([...table.from, ...'妳牠彿揹'].map((char, i) => [char, to[i] ?? char]))

/** characters that only some words change; zhe is a particle after a verb, else zhu, to write */
const IN_WORDS: [RegExp, string][] = [
  [/乾(?![坤隆陵嘉卦清])/g, '干'],
  [/(?<!商角)徵(?!羽)/g, '征'],
  [/(?<=[看帶穿揹拿抱寫叫唱讀聽])著(?=[書錄有稱]|作業|名[字牌片])/g, '着'],
  [/著(?=[急火手眼重陸迷落涼裝色])/g, '着'],
  [/(?<![名原專編巨論顯卓昭土遺譯拙所撰])著(?![作名述稱書者錄有])/g, '着'],
  [/瞭(?!望)/g, '了'],
  [/甚(?=麼)/g, '什'],
  [/彷(?=彿)/g, '仿'],
  [/(?<![慰蘊狼枕])藉(?!藉)/g, '借'],
]
/** what shows a text to be Traditional that has no other character of the table */
const SIGN = new RegExp(
  '[擦晾曬烘吹餅果喝]乾|乾[旱杯淨脆燥草透布了]|瞭解|明瞭|[特象]徵|徵[得求收兵]|藉[口由此助著]|' +
    '著[急火手眼重涼色]|[睡找]不著|' +
    '[看跟穿拿沿循朝抱靠叫唱坐站笑走躺等忙想睡找下留亮放望]著(?![作名述者書书])',
)

/** Traditional characters with one reading whose Simplified form has several */
const READINGS = new Map(
  (
    '髮f-a4 發f-a1 隻zh-i1 乾g-an1 幹g-an4 鬥d-ou4 儘j-in3 捲j-van3 瞭l-iao3 彆b-ie4 僕p-u2 髒z-ang1 ' +
    '臟z-ang4 捨sh-e3 沖ch-ong1 係x-i4 闢p-i4 鬨h-ong4 舖p-u4 佔zh-an4 揹b-ei1 樸p-u3'
  )
    .split(' ')
    .map((pair): [string, Syllable] => [pair.charAt(0), pair.slice(1)]),
)

/** the text to look up, as long as `text`, and the readings its Traditional characters settle */
export function simplify(text: string): { text: string; readings: Map<number, Syllable> } {
  const readings = new Map<number, Syllable>()
  // Simplified text has this one too, in old names
  const shows = (char: string) => char !== '於' && SIMPLE.has(char)
  if (![...text].some(shows) && !SIGN.test(text)) return { text, readings }
  let out = text
  for (const [pattern, simple] of IN_WORDS) out = out.replace(pattern, simple)
  out = out.replace(/[㐀-鿿]/g, (char) => SIMPLE.get(char) ?? char)
  for (let i = 0; i < text.length; i++) {
    const reading = READINGS.get(text.charAt(i))
    if (reading && out[i] !== text[i]) readings.set(i, reading)
  }
  return { text: out, readings }
}
