// SPDX-License-Identifier: Apache-2.0
/**
 * Our own readings of characters with several (docs/spec/tts.md, 3): words that the pinned data
 * lacks or reads otherwise, and rules for a character that no known word decides.
 */
import type { Syllable, ZhData } from './data'
import type { Seg } from './sandhi'

/** "character reading": words in which the character reads so; the rest of a word reads as usual */
export const POLYPHONE_WORDS: Record<string, string> = {
  '还 h-uan2': '还书 还钱 还款 还账 还完 还掉',
  '行 h-ang2': '入行 支行 总行 琴行 投行',
  '长 zh-ang3': '长高 长胖 长出',
  '长 ch-ang2': '全长 最长 多长 边长 加长 体长 片长 长时间 长尾 长裙 长凳 长绳 长椅',
  '得 d-e5': '变得 弄得 搞得 闹得 害得',
  '为 -uei2': '称之为',
  '了 l-iao3': '要不了',
  '地 d-e5': '伤心地 系统地',
  '重 ch-ong2':
    '重写 重做 重说 重看 重来 重装 重排 重拍 重录 重算 重发 重学 重走 重试 重选 重开 重抄 重画 重编 重塑 重构 重回 重整 重振 重见 重置',
  '好 h-ao4': '好面子 好强 好赌',
  '发 f-a4': '染发 银发 假发 美发 发丝 发夹 发梢',
  '干 g-an1': '晒干 擦干 吹干 烤干 喝干 干湿 干热 干妈',
  '当 d-ang4': '正当',
  '中 zh-ong4': '中枪 猜中 选中 射中 考中 抽中 投中',
  '相 x-iang4': '相框',
  '分 f-en4': '一分子 糖分 缘分 情分 职分',
  '教 j-iao1': '教课 教会了',
  '觉 j-iao4': '睡懒觉 睡大觉 一觉',
  '空 k-ong4': '空当',
  '乐 -ve4': '乐迷 乐声 哀乐',
  '落 l-a4': '丢三落四',
  '没 m-o4': '隐没',
  '难 n-an4': '有难 矿难 有难同当',
  '切 q-ie1': '切开 切块 切碎 切菜 切成 切好 切到 切换 切点 切线',
  '调 t-iao2': '调低 调高 调亮 调暗 调大 调小 微调 可调 回调 调速 调酒师',
  '调 d-iao4': '跑调 走调',
  '传 zh-uan4': '白蛇传 名人传',
  '藏 z-ang4': '青藏 川藏 藏语 藏文 藏民 藏医 藏传 藏区 藏獒 藏羚羊 藏红花 藏餐 进藏',
  '处 ch-u3': '处在 身处',
  '弹 t-an2': '弹琵琶 弹出 弹跳 弹起 弹开 弹回 弹指 弹窗 弹塑性 弹钢琴 弹吉他 弹奏 弹唱',
  '弹 d-an4': '弹珠',
  '倒 d-ao3': '倒班',
  '朝 ch-ao2': '朝阳门',
  '应 -ing4': '接应 应激 应诉',
  '只 zh-i1': '两只 三只 四只 五只 六只 七只 八只 十只',
  '种 zh-ong4': '种瓜 接种 播种机',
  '转 zh-uan4': '转动 空转',
  '量 l-iang2': '量杯',
  '差 ch-a1': '时差 温差 落差 反差 相差 相位差 一字之差',
  '兴 x-ing1': '生意兴隆',
  '曲 q-v3': '编曲 名曲 一曲 随想曲 唱曲',
  '假 j-ia4': '事假 婚假 年假',
  '背 b-ei1': '背着 背书包 背不动 背起',
}

/**
 * "reading pattern", the first that fits. A pattern sees up to eight characters before, a
 * letter, a mark and up to eight characters after. The mark is `_` for a character that is a word
 * of its own, `+` or `-` where it begins or ends a word without a phrase reading, `=` elsewhere in
 * a word. The letter is the first of a part-of-speech tag: after `_` that of the word before (x at
 * the start), else the word's own. N stands for a numeral, H for any Chinese character, E for the
 * end of a clause.
 */
const RULES: Record<string, string[]> = {
  还: [
    'h-ai2 =给(?:[你我他她它您]们?|人家|大家)(?:买|打|做|写|讲|留|带|送|寄|唱|准备|介绍|安排|倒)',
    'h-uan2 _(?:E|[您你他她它我咱](?!妈)|人家|谁|了(?!得|解)|的|吗|吧|清(?!楚|晰|醒))',
    'h-uan2 _不(?:了(?!解)|清(?!楚)|起(?![床来身])|上(?![班课学车来去]))',
    'h-uan2 (?:必须|按时|按期|尽快|及时|提前)._|_(?!一块)N+[多几]?(?:年|个月|元|块|亿|美元|笔|期)',
  ],
  行: [
    'h-ang2 (?:[这那哪每]一|哪|每|第N+|们[这那]|[干爱]一).[_=-]|(?<!一)N(?<!一).[_-]',
    'h-ang2 N.[_=-][小大白]?(?:字|诗|树|泪|眼泪|文字|数字|代码|脚印)|[这那]._(?!E|[不吗吧呢得])',
  ],
  长: [
    'zh-ang3 _(?:[得出满高大胖成在到着过什啥]|[这那怎]么|了?(?:个|[一两几][个颗张身头双脸副片层]))',
    'zh-ang3 (?:正在|刚|会|疯|没|越)._(?!的)',
    'ch-ang2 _|[更太很较超].-',
  ],
  得: [
    'd-e2 [^va]_了|m_N|_(?:第N|冠军|亚军|奖|满分|高分|金牌|银牌|州)|_N+(?:分(?!钟)|票|等奖)|渐._',
    'd-ei3 _(?:先|赶快|赶紧|马上|立刻|尽快|提前|早点|注意|小心)|[还也就总都又必非].[_-]',
    'd-e5 _(?:E|[很太了])',
    // only after what is surely no verb: the dictionary tags many verbs and adjectives as nouns
    'd-ei3 [rtx]_|(?:[事人天]|孩子|老师|恐怕|至少|大概|起码|可能)._',
    'd-e5 _',
  ],
  为: [
    '-uei2 [称成作改选变分评列视定任誉译奉结转化升降沦判聘封约均皆即实应最颇甚尤极何].[_-]',
    '-uei2 (?:命名|取名)._|(?<![所可之])以(?![后前来及为便])H{1,7}._',
    '-uei2 _H{1,5}(?<![究厕场诊住])所(?![有以在])|_(?:[例准期止零负正难伍伴王冰]|[主辅本首]E)',
    '-uei2 _(?:人(?![民们类家生])|一(?![个位名些家点])|N+(?!N|[个位名条件天]))',
  ],
  了: ['l-iao3 [^他她我你它们人还也都就]得u_(?:E|[吗呢这那的多他她你我])|_却(?:了|H{0,2}[愿事债])'],
  地: [
    'd-i4 \\+|[^dzu]-|(?:^|[^H]|[这那哪每整][块片]|[这那拖扫种耕犁把租买卖此占在])._',
    'd-i4 _[的是很太有也都里面]|[^adz]_(?:E|[上下中])',
  ],
  着: ['zh-ao2 [不得].[_-](?![急手边陆装眼])|睡._(?!觉)'],
  重: ['ch-ong2 (?:N|层).[_-]'],
  数: [
    'sh-u3 _(?:一下|一数|数(?![字学量据目])|星星|[不得][清完出尽过]|[了着到他她你我钱清羊完])',
    'sh-u3 (?:把H{1,4}|数[了一]|[来你会再先在]|从头|重新)._(?![字学量据目轴码])',
  ],
  干: [
    'g-an1 (?:[晒烘擦吹晾烤烧喝未榨抽哭流沥很太]|还没|有点|特别|非常)._(?:E|[了的后再就])',
    'g-an1 (?:衣服|头发|毛巾|油漆|墨|嗓子|[地河湖汗泪血嘴]|[河湖]水|嘴唇|皮肤)(?:[都也全就早快不没还]|已经)*._(?![活什啥])',
  ],
  当: ['d-ang4 [把拿将]H{1,6}._(?![上时])|上(?:[了过]|H{1,4}的)._(?:E|了)'],
  中: ['zh-ong4 _[了过](?!解)|_[大头]奖|[打猜射击选考押抽投].[_-]'],
  相: ['x-iang4 [照拍]了?[一两几张个]{0,2}._(?![互信同似关对比当])'],
  和: ['h-uo2 [房在先会要来去]._[面泥](?![条包粉对前])'],
  教: ['j-iao1 (?<![信佛道宗入邪传].|n)_|n_[我你他她您咱孩学会给人大过了得]'],
  觉: ['j-iao4 睡H{0,4}._'],
  空: ['k-ong4 _N+(?:格|行|个字|段)|[有没抽]._(?:E|[了吗呢吧来去就再时儿陪帮])'],
  落: [
    // left behind: something one carries, in a place one leaves
    'l-a4 (?:把H{1,8}|手机|钥匙|钱包|伞|包|眼镜|书|东西|文件|行李|证)[都又也]?._[在到](?:[家车店那这]|办公|公司|学校|教室|宿舍|酒店|饭店|出租|地铁|飞机)',
    'l-a4 _了N+[个行页句项]',
  ],
  没: ['m-o4 _过了?(?:[膝头腰脚屋胸]|小腿)'],
  切: ['q-ie1 _(?![不莫勿记忌])'],
  调: [
    't-iao2 (?:[音量度光灯]|频道|空调|时间|闹钟)._',
    't-iao2 (?<![间色冷暖].)_[一高低大小亮暗成至好整松紧慢快匀淡浅深了得过个味音频弦酒]',
  ],
  传: ['zh-uan4 (?<![上宣下].)[_-]”'],
  处: ['ch-u4 [之放].=在', 'ch-u3 (?<![N这那哪某各每何之放].)_(?:[得了过在久]|不[好来])'],
  弹: ['t-an2 (?<![颗枚发中炸导原氢核飞投扔].)_'],
  倒: [
    'd-ao3 [摔跌打推吹撞病累压绊击刮放吓滑晕昏卧栽扳拉难醉砍震考饿笑扑踢拖按].[_-]',
    'd-ao3 (?:[树墙楼塔桥杆国店厂人]|房子?|公司|架子?|瓶子?|牌子?)[都也就又全快]*._(?:E|了)',
    'd-ao3 _N+[次趟班](?:[车飞]|地铁)',
  ],
  只: ['zh-i1 (?:N|[每半]).[_=-]|[这那哪].[_=+-](?![是能有要会不好想用需剩在为限求够])'],
  种: [
    'zh-ong4 (?<![N这那哪各某何种此该每多品].)_(?:[了着过树花菜地田草瓜豆粮麦棉葱蒜茶果满上下些点在得出]|的是|水稻|小麦|玉米|庄稼|蔬菜|土豆)',
  ],
  转: [
    'zh-uan4 [绕围]着?H{0,6}._|_(?:了?N*大?圈|个不停|来转去|得)',
    'zh-uan4 (?:不停地|飞快地|风扇|轮子?|地球|陀螺|风车|指针|月亮)H{0,2}._(?![发给交账身让移])',
  ],
  量: [
    'l-iang2 (?<![足适大少].)_(?:一[下量]|[了着完好出房尺]|体[温重]|血压|身高|腰围|长度)',
    'l-iang2 [先来去再你我他她给帮没要会请门]._',
  ],
  差: ['ch-a1 之._'],
  曲: ['q-v3 _(?![折线解直速木])'],
  假: ['j-ia4 (?:[请放休销准批补]H{0,4}|天的?)._(?:E|[了的回去])'],
  背: ['b-ei1 _(?:[起我你他她它孩老到]|了?[一两几][个只大]|不动)|把[我你他她它孩老]H{0,3}._'],
}
const NUMERALS = '一二两三四五六七八九十百千万几'
const pattern = (text: string): RegExp =>
  new RegExp(
    text
      .replaceAll('[^H]', '[^一-鿿]')
      .replaceAll('[N', `[${NUMERALS}`)
      .replaceAll('N', `[${NUMERALS}]`)
      .replaceAll('H', '[一-鿿]')
      .replaceAll('E', '(?:$|[^一-鿿])'),
  )
const COMPILED = new Map(
  Object.entries(RULES).map(([char, rules]) => [
    char,
    rules.map((rule) => {
      const space = rule.indexOf(' ')
      return { reading: rule.slice(0, space), fits: pattern(rule.slice(space + 1)) }
    }),
  ]),
)

/** the readings our rules give, by offset in the text of `seg` */
export function ownReadings(seg: readonly Seg[], data: ZhData): Map<number, Syllable> {
  const own = new Map<number, Syllable>()
  const text = seg.map(([word]) => word).join('')
  let at = 0
  seg.forEach(([word, tag], n) => {
    for (let i = 0; i < word.length; i++, at++) {
      const rules = COMPILED.get(word[i] ?? '')
      if (!rules) continue
      let mark = '='
      if (word.length === 1) mark = '_'
      else if (!data.phrases.has(word)) mark = i === 0 ? '+' : i === word.length - 1 ? '-' : '='
      const letter = (mark === '_' ? seg[n - 1]?.[1] : tag)?.[0] ?? 'x'
      const seen = text.slice(Math.max(0, at - 8), at) + letter + mark + text.slice(at + 1, at + 9)
      const hit = rules.find((rule) => rule.fits.test(seen))
      if (hit) own.set(at, hit.reading)
    }
  })
  return own
}
