// SPDX-License-Identifier: Apache-2.0
/**
 * Mandarin tone sandhi as misaki's ZHG2P v1.1 does it (tone_sandhi.py; algorithm after misaki
 * and PaddleSpeech, Apache-2.0): word merges before the pinyin lookup (bu, yi, reduplication,
 * third tones, er), then per word bu, yi, neutral-tone and third-tone rules on the finals.
 *
 * One deliberate change (docs/spec/tts.md, 3): yi keeps tone 1 inside numbers (after a
 * numeral, before a digit, in decimals), in ordinals even when di4 is a separate word, and in
 * dates (yi1 yue4, yi1 hao4); misaki gives such a yi tone 2 or 4.
 */
import type { Syllable, ZhData } from './data'
import { lazyPinyin } from './pinyin'
import { cutForSearch } from './segment'

/** [word, part-of-speech tag] */
export type Seg = [string, string]
/** our readings (polyphones.ts) by offset in the text */
type OwnReadings = ReadonlyMap<number, Syllable>

const BU = '不'
const YI = '一'
const DI = '第'
const X_ENG = new Set(['x', 'eng'])
/** characters Python's str.isnumeric() accepts in the CJK block, plus digits */
const NUMERIC = new Set(
  '0123456789一七万三九二五亖亿什仟仨伍佰億兆兩八六十千卄卅卌叁参參叄四壱壹幺廾廿弌弍弎弐拾捌柒漆玖百肆萬貮貳贰阡陆陌陸零',
)
/** our yi rule: numerals and units, and the digits */
const NUMERALS = new Set('零〇一二三四五六七八九十百千万亿两')
const DIGITS = new Set('零〇一二三四五六七八九')
const MONTH = '月'
const HAO = '号'
const DAY = new Set('日号')
const DIAN = '点'
const PUNC = new Set("、：，；。？！“”‘’':,;.?!")
/** misaki's must_neural_tone_words and must_not_neural_tone_words */
const MUST_NEUTRAL = new Set(
  (
    '一辈 丈人 丈夫 上司 上头 下巴 下水 不由 世故 东家 东西 两口 丧气 ' +
    '丫头 主意 买卖 事情 云彩 交情 亲家 亲戚 人家 什么 介绍 休息 伙计 ' +
    '似的 位置 体面 作坊 佩服 使唤 便宜 倒腾 兄弟 先生 关系 养活 冒失 ' +
    '冤家 冤枉 冷战 凉快 凑合 凤凰 出息 分析 利害 利索 利落 别人 别扭 ' +
    '刺激 刺猬 前头 力气 功夫 动弹 动静 勤快 匀称 包涵 包袱 千斤 厉害 ' +
    '厚道 口袋 叫唤 吆喝 合同 吉他 名堂 名字 后头 吓唬 含糊 告示 告诉 ' +
    '和尚 咕噜 咖喱 咳嗽 哆嗦 哈欠 哑巴 唾沫 商量 喇叭 喇嘛 喉咙 喜欢 ' +
    '喽啰 嘀咕 嘟囔 嘱咐 嘴巴 困难 在乎 地方 地道 壮实 外甥 多么 多少 ' +
    '大人 大夫 大意 大方 大爷 太阳 头发 女婿 奴才 妖精 妥当 妯娌 姐夫 ' +
    '姑娘 委屈 姥爷 娘家 婆家 媒人 媳妇 嫁妆 字号 学问 官司 实在 客气 ' +
    '家伙 寒碜 寡妇 对付 对头 将军 将就 小伙 小气 少爷 尾巴 屁股 岁数 ' +
    '工夫 差事 巴掌 巴结 师傅 师父 希罕 帐篷 帮手 干事 幸福 庄稼 应酬 ' +
    '开通 弄堂 弟兄 张罗 得罪 心思 志气 忙活 快活 念叨 念头 怎么 思量 ' +
    '怪物 悟性 惦记 意思 意识 懒得 戏弄 戒指 扁担 扎实 扑腾 打发 打听 ' +
    '打扮 打算 打量 扫帚 扫把 折腾 护士 报复 抬举 拖沓 招呼 招牌 拨弄 ' +
    '拳头 拾掇 指头 指甲 挑剔 挖苦 提防 收成 收拾 故事 新鲜 时候 明白 ' +
    '暖和 月亮 月饼 朋友 木匠 木头 本事 机灵 枇杷 枕头 架势 柴火 栅栏 ' +
    '核桃 棉花 棒槌 棺材 槟榔 模糊 欺负 正经 母亲 比方 泥鳅 活泼 浪头 ' +
    '消息 清楚 温和 溜达 滑溜 漂亮 火候 灯笼 炊帚 点心 烂糊 烟筒 烧饼 ' +
    '热闹 照顾 熟悉 爱人 父亲 爽快 牌楼 牙碜 牢骚 牲口 特务 状元 狐狸 ' +
    '玄乎 玫瑰 玻璃 琉璃 琢磨 琵琶 甘蔗 甜头 生意 畜生 疏忽 疙瘩 疟疾 ' +
    '痛快 痢疾 白净 盘算 盘缠 相声 眉毛 眨巴 眯缝 眼睛 知识 石匠 石头 ' +
    '石榴 码头 砚台 祖宗 福气 秀才 秀气 秧歌 称呼 稀罕 稳当 窗户 窝囊 ' +
    '窟窿 笑话 笑语 笤帚 答应 算盘 算计 篱笆 簸箕 粮食 精神 糊涂 糟蹋 ' +
    '糨糊 累赘 红火 结实 编辑 罐头 罗嗦 翻腾 老婆 老实 老爷 耳朵 耷拉 ' +
    '耽搁 耽误 聪明 胡同 胡琴 胡萝 胭脂 胳膊 能耐 脊梁 脑袋 脾气 膏药 ' +
    '自在 舌头 舒坦 舒服 芝麻 苍蝇 苗头 苗条 荒唐 荸荠 菩萨 萝卜 葡萄 ' +
    '葫芦 薄荷 蘑菇 蚂蚱 蛤蟆 蜡烛 行当 行李 街坊 衙门 衣服 衣裳 补丁 ' +
    '裁缝 见识 规矩 计划 认识 记号 记性 讲究 豆腐 财主 费用 趔趄 跟头 ' +
    '跳蚤 踏实 转悠 软和 过去 运气 这个 这么 连累 迷糊 造化 逻辑 道士 ' +
    '邋遢 那个 那么 部分 里头 里脊 钥匙 铁匠 铃铛 铺盖 锄头 门道 闺女 ' +
    '阔气 队伍 难为 风筝 馄饨 馒头 首饰 马虎 骆驼 骨头 高粱 鸳鸯 麻利 ' +
    '麻烦 '
  )
    .trim()
    .split(' '),
)
const MUST_NOT_NEUTRAL = new Set(
  (
    '长长了 人人 以下 佼佼 冉冉 分子 卵子 原子 吵吵 哈哈 女子 娃哈哈 学子 ' +
    '家家户户 局地 干嘛 幺幺 恳恳 想想 打打 攘攘 数数 整整 死死 熙熙 瓜子 ' +
    '电子 男子 留得 石子 算子 考考 耕地 花花草草 莘莘 莲子 落地 虎虎 袅袅 ' +
    '量子 青青 '
  )
    .trim()
    .split(' '),
)

const tone = (final: string, t: string): string => final.slice(0, -1) + t
const toneOf = (final: string | undefined): string => (final ?? '').slice(-1)
const allThree = (finals: readonly string[]): boolean => finals.every((f) => toneOf(f) === '3')
const isReduplication = (word: string): boolean => word.length === 2 && word[0] === word[1]
const inNeutral = (word: string): boolean =>
  MUST_NEUTRAL.has(word) || MUST_NEUTRAL.has(word.slice(-2))

/** finals with yi fixed to n2 for the interjection en (pypinyin >= 0.44 gives none) */
function wordFinals(word: string, data: ZhData, own: OwnReadings, start: number): string[] {
  const finals = lazyPinyin(word, data, own, start).finals
  ;[...word].forEach((c, i) => {
    if (c === '嗯') finals[i] = 'n2'
  })
  return finals
}

/** two parts of a word: its shortest search sub-word and the rest */
function splitWord(word: string, data: ZhData): [string, string] {
  const parts = cutForSearch(word, data).sort((a, b) => a.length - b.length)
  const first = parts[0] ?? word
  return word.indexOf(first) === 0
    ? [first, word.slice(first.length)]
    : [word.slice(0, word.length - first.length), first]
}

function neutralSandhi(word: string, pos: string, input: string[], data: ZhData): string[] {
  let finals = input
  if (MUST_NOT_NEUTRAL.has(word)) return finals
  const last = finals.length - 1
  for (let j = 1; j < word.length; j++)
    if (word[j] === word[j - 1] && 'nva'.includes(pos[0] ?? '-'))
      finals[j] = tone(finals[j] ?? '', '5')
  const ge = word.indexOf('个')
  const end = word.slice(-1)
  const before = ge >= 1 ? (word[ge - 1] ?? '') : ''
  if (end && '吧呢啊呐噻嘛吖嗨呐哦哒滴哩哟喽啰耶喔诶'.includes(end))
    finals[last] = tone(finals[last] ?? '', '5')
  // ours: not where they read di4 (mudi, caodi) or de2 (huode), which misaki makes neutral too
  else if (/的$|地$|^..不得$|^.不得$/.test(word) && finals[last]?.startsWith('e'))
    finals[last] = tone(finals[last] ?? '', '5')
  else if (/^(?:了|着|过)$/.test(word) && pos[0] === 'u' && /^(?:e|uo)\d/.test(finals[0] ?? ''))
    finals[last] = tone(finals[last] ?? '', '5')
  else if (word.length > 1 && '们子'.includes(end) && ['r', 'n'].includes(pos))
    finals[last] = tone(finals[last] ?? '', '5')
  else if (word.length > 1 && '上下'.includes(end) && ['s', 'l', 'f'].includes(pos))
    finals[last] = tone(finals[last] ?? '', '5')
  else if (
    word.length > 1 &&
    '来去'.includes(end) &&
    '上下进出回过起开'.includes(word.slice(-2, -1))
  )
    finals[last] = tone(finals[last] ?? '', '5')
  else if (
    (ge >= 1 && (NUMERIC.has(before) || '几有两半多各整每做是'.includes(before))) ||
    word === '个'
  )
    finals[ge] = tone(finals[ge] ?? '', '5')
  else if (inNeutral(word)) finals[last] = tone(finals[last] ?? '', '5')

  const parts = splitWord(word, data)
  const lists = [finals.slice(0, parts[0].length), finals.slice(parts[0].length)]
  parts.forEach((part, i) => {
    const list = lists[i] ?? []
    if (inNeutral(part) && list.length)
      list[list.length - 1] = tone(list[list.length - 1] ?? '', '5')
  })
  finals = lists.flat()
  return finals
}

function buSandhi(word: string, finals: string[]): string[] {
  if (word.length === 3 && word[1] === BU) finals[1] = tone(finals[1] ?? '', '5')
  else
    for (let i = 0; i + 1 < word.length; i++)
      if (word[i] === BU && toneOf(finals[i + 1]) === '4') finals[i] = tone(finals[i] ?? '', '2')
  return finals
}

/** our rule: this yi keeps tone 1 (numbers, ordinals, dates) */
function keepsYi1(word: string, i: number, before: string, after: string): boolean {
  const prev = i > 0 ? (word[i - 1] ?? '') : before
  const rest = word.slice(i + 1) + after
  const next = rest[0] ?? ''
  if (prev === DI || NUMERALS.has(prev) || DIGITS.has(next) || next === MONTH || next === HAO)
    return true
  if (prev === MONTH && DAY.has(next)) return true
  return next === DIAN && DIGITS.has(rest[1] ?? '')
}

function yiSandhi(word: string, finals: string[], before: string, after: string): string[] {
  if (word.includes(YI) && [...word].every((c) => c === YI || NUMERIC.has(c))) return finals
  if (word.length === 3 && word[1] === YI && word[0] === word[2])
    finals[1] = tone(finals[1] ?? '', '5')
  else if (word.startsWith('第一')) finals[1] = tone(finals[1] ?? '', '1')
  else
    for (let i = 0; i + 1 < word.length; i++) {
      if (word[i] !== YI) continue
      // the phrase data may already carry a sandhi tone (yi2 yue4): set tone 1 back
      if (keepsYi1(word, i, before, after)) finals[i] = tone(finals[i] ?? '', '1')
      else if (['4', '5'].includes(toneOf(finals[i + 1]))) finals[i] = tone(finals[i] ?? '', '2')
      else if (!PUNC.has(word[i + 1] ?? '')) finals[i] = tone(finals[i] ?? '', '4')
    }
  return finals
}

function threeSandhi(word: string, input: string[], data: ZhData): string[] {
  const finals = input
  if (word.length === 2 && allThree(finals)) finals[0] = tone(finals[0] ?? '', '2')
  else if (word.length === 3) {
    const parts = splitWord(word, data)
    if (allThree(finals)) {
      if (parts[0].length === 2) {
        finals[0] = tone(finals[0] ?? '', '2')
        finals[1] = tone(finals[1] ?? '', '2')
      } else if (parts[0].length === 1) finals[1] = tone(finals[1] ?? '', '2')
    } else {
      const lists = [finals.slice(0, parts[0].length), finals.slice(parts[0].length)]
      lists.forEach((sub, i) => {
        const first = lists[0] ?? []
        if (allThree(sub) && sub.length === 2) sub[0] = tone(sub[0] ?? '', '2')
        else if (
          i === 1 &&
          !allThree(sub) &&
          toneOf(sub[0]) === '3' &&
          toneOf(first[first.length - 1]) === '3'
        )
          first[first.length - 1] = tone(first[first.length - 1] ?? '', '2')
      })
      return lists.flat()
    }
  } else if (word.length === 4) {
    const lists = [finals.slice(0, 2), finals.slice(2)]
    for (const sub of lists) if (allThree(sub)) sub[0] = tone(sub[0] ?? '', '2')
    return lists.flat()
  }
  return finals
}

/** misaki's modified_tone; `before` and `after` are the text around the word (our yi rule) */
export function modifiedTone(
  word: string,
  pos: string,
  finals: string[],
  data: ZhData,
  before: string,
  after: string,
): string[] {
  let out = buSandhi(word, finals)
  out = yiSandhi(word, out, before, after)
  out = neutralSandhi(word, pos, out, data)
  return threeSandhi(word, out, data)
}

// ---- merges before the pinyin lookup (misaki's pre_merge_for_modify) ----

function mergeBu(seg: Seg[]): Seg[] {
  const out: Seg[] = []
  seg.forEach(([w, pos], i) => {
    let word = w
    if (!X_ENG.has(pos) && i > 0 && seg[i - 1]?.[0] === BU) word = BU + word
    const nextPos = seg[i + 1]?.[1]
    if (word !== BU || nextPos === undefined || X_ENG.has(nextPos)) out.push([word, pos])
  })
  return out
}

function mergeYi(seg: Seg[]): Seg[] {
  const first: Seg[] = []
  for (let i = 0; i < seg.length; i++) {
    const [word, pos] = seg[i] as Seg
    const prev = seg[i - 1]
    const next = seg[i + 1]
    const last = first[first.length - 1]
    if (
      i >= 1 &&
      word === YI &&
      prev &&
      next &&
      last &&
      prev[0] === next[0] &&
      prev[1] === 'v' &&
      !X_ENG.has(next[1])
    ) {
      last[0] = last[0] + YI + next[0]
      i++
    } else first.push([word, pos])
  }
  const out: Seg[] = []
  for (const [word, pos] of first) {
    const last = out[out.length - 1]
    if (last && last[0] === YI && !X_ENG.has(pos)) last[0] += word
    else out.push([word, pos])
  }
  return out
}

function mergeReduplication(seg: Seg[]): Seg[] {
  const out: Seg[] = []
  for (const [word, pos] of seg) {
    const last = out[out.length - 1]
    if (last && word === last[0] && !X_ENG.has(pos)) last[0] += word
    else out.push([word, pos])
  }
  return out
}

function mergeThreeTones(
  seg: Seg[],
  data: ZhData,
  own: OwnReadings,
  test: (a: string[], b: string[]) => boolean,
): Seg[] {
  let at = 0
  const finals = seg.map(([word, pos]) => {
    const start = at
    at += word.length
    return X_ENG.has(pos) ? ['0'] : wordFinals(word, data, own, start)
  })
  const merged = seg.map(() => false)
  const out: Seg[] = []
  seg.forEach(([word, pos], i) => {
    const prev = seg[i - 1]
    const last = out[out.length - 1]
    if (
      !X_ENG.has(pos) &&
      prev &&
      last &&
      test(finals[i - 1] ?? [], finals[i] ?? []) &&
      !merged[i - 1]
    ) {
      if (!isReduplication(prev[0]) && prev[0].length + word.length <= 3) {
        last[0] += word
        merged[i] = true
        return
      }
    }
    out.push([word, pos])
  })
  return out
}

function mergeEr(seg: Seg[]): Seg[] {
  const out: Seg[] = []
  seg.forEach(([word, pos], i) => {
    const last = out[out.length - 1]
    if (i >= 1 && word === '儿' && last && !X_ENG.has(last[1])) last[0] += word
    else out.push([word, pos])
  })
  return out
}

export function preMerge(input: Seg[], data: ZhData, own: OwnReadings): Seg[] {
  let seg = mergeBu(input)
  seg = mergeYi(seg)
  seg = mergeReduplication(seg)
  seg = mergeThreeTones(seg, data, own, (a, b) => allThree(a) && allThree(b))
  seg = mergeThreeTones(
    seg,
    data,
    own,
    (a, b) => toneOf(a[a.length - 1]) === '3' && toneOf(b[0]) === '3',
  )
  return mergeEr(seg)
}
