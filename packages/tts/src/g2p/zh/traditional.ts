// SPDX-License-Identifier: Apache-2.0
/**
 * Traditional Chinese put into the Simplified characters of the dictionaries, one for one, for
 * the reading only (docs/spec/tts.md, 3).
 */
import type { Syllable, ZhData } from './data'
import { posCut } from './segment'
import table from './traditional.json' with { type: 'json' }

const to = [...table.to, ...'你它佛背']
const SIMPLE = new Map([...table.from, ...'妳牠彿揹'].map((char, i) => [char, to[i] ?? char]))

/** characters that Simplified text has too: a word of the dictionary tells which one is meant */
const BY_WORD: Record<string, string> = { 著: '着', 乾: '干', 徵: '征', 瞭: '了', 藉: '借' }
const bySimple = (word: string) => word.replace(/[著乾徵瞭藉]/g, (char) => BY_WORD[char] ?? char)
/** verbs that take the particle zhe, for the pairs that the dictionary lacks */
const VERBS =
  '看听说读写唱叫喊笑哭站坐躺睡走跑跳飞爬拿提抱背扛抬推拉拖牵带穿戴披放摆挂贴插盖开关亮闪冒流飘下刮吹晒等守忙想' +
  '盼念记留住藏躲追跟陪围绕沿循朝向对靠倚挨隔透含咬吃喝抽端捧握抓捏按压踩骑玩闹吵弹敲画数找盯望闻忍饿急装试列接' +
  '衬盛立顺泛长排系绘铺映照缀嵌伴配镶垂随饰夹叠载顶停刻布托点缠沾裹连摊绣浮包覆悬赶种涂织卷散盘罩待踏怀打套搭持' +
  '撒燃积竖迎晾漂聚衔伸勾雕钉堆倒架撑敞拥搁迈缝染举摞栖蒙露拎淌扯煮捆响跨垫塞顾乘扶护束绷刷填醒活陷笼'
const PARTICLE = new RegExp(`[${VERBS}]$|[睡找用够摸见碰猜买点]不$`)

/** Traditional characters with one reading whose Simplified form has several */
const READINGS = new Map(
  (
    '髮f-a4 發f-a1 隻zh-i1 乾g-an1 幹g-an4 鬥d-ou4 儘j-in3 捲j-van3 瞭l-iao3 彆b-ie4 僕p-u2 髒z-ang1 ' +
    '臟z-ang4 捨sh-e3 沖ch-ong1 係x-i4 闢p-i4 鬨h-ong4 舖p-u4 佔zh-an4 揹b-ei1 樸p-u3 籲-v4 蔘sh-en1 ' +
    '桿g-an3 縴q-ian4 癥zh-eng1 捱-ai2 噹d-ang1 摺zh-e2 麴q-v1 瀋sh-en3 纍l-ei2'
  )
    .split(' ')
    .map((pair): [string, Syllable] => [pair.charAt(0), pair.slice(1)]),
)

/** the text to look up, as long as `input`, and the readings its Traditional characters settle */
export function simplify(input: string, data: ZhData) {
  const readings = new Map<number, Syllable>()
  const text = input.replace(
    /[\uf900-\ufaff]/g,
    (char) => /^.$/.exec(char.normalize('NFC'))?.[0] ?? char,
  )
  const plain = text
    .replace(/[㐀-鿿]/g, (char) => SIMPLE.get(char) ?? char)
    .replace(/甚么/g, '什么')
    .replace(/彷佛/g, '仿佛')
  // Simplified text has this one too, in old names
  let traditional = plain.replace(/于/g, '於') !== text.replace(/于/g, '於')
  const out = plain.split('')
  const alone: number[] = []
  if (bySimple(plain) !== plain) {
    const freq = {
      has: (word: string) => data.freq.has(word) || data.freq.has(bySimple(word)),
      get: (word: string) =>
        data.freq.get(word) || (word.length > 1 ? data.freq.get(bySimple(word)) : undefined),
    }
    let at = 0
    for (const { word } of posCut(plain, { ...data, freq })) {
      const simple = bySimple(word)
      const before = plain.slice(0, at)
      if (simple !== word && word.length > 1 && !data.freq.get(word)) {
        out.splice(at, word.length, ...simple)
        traditional = true
      } else if (word === '著' && PARTICLE.test(before)) {
        // at the end of a clause it may be "written by", after a name
        if (/不$/.test(before) || /[一-鿿]/.test(plain.charAt(at + 1))) traditional = true
        alone.push(at)
      } else if (simple !== word && word.length === 1 && word !== '著') alone.push(at)
      at += word.length
    }
  }
  if (!traditional) return { text, readings }
  for (const at of alone)
    if (plain.startsWith('徵羽', at)) readings.set(at, 'zh-i3')
    else out[at] = bySimple(plain.charAt(at))
  for (let i = 0; i < text.length; i++) {
    const reading = READINGS.get(text.charAt(i))
    if (reading && out[i] !== text[i]) readings.set(i, reading)
  }
  return { text: out.join(''), readings }
}
