#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Language mentions in template metadata (docs/spec/template-semantics.md, Metadata
 * languages): every template is shown translated, so its tags and descriptions never say
 * which language its own text is written in ("French", its Chinese word, "en japonais",
 * "Traditional Chinese"). A template whose subject is a language (a French lesson, a
 * Hangul calligraphy class) keeps them.
 *
 *   node tools/lang-mentions.mjs            # report what is left, by template
 *   node tools/lang-mentions.mjs --write    # remove what can be removed safely
 *   node tools/lang-mentions.mjs --json     # the report as JSON (for translators)
 *
 * `--write` deletes language tags and the language words of descriptions where the
 * sentence still reads without them; everything else is reported, to be reworded by a
 * translator (AGENTS.md).
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { detectTemplateLanguage } from '../scripts/detect-lang.mjs'
import { deleteAt, setAt } from './lib/json-text-edit.mjs'

/** Languages whose names the metadata may use: the catalogue's detected ones and a few more. */
const CODES = [
  'en',
  'zh',
  'ja',
  'es',
  'fr',
  'ko',
  'de',
  'ar',
  'pt',
  'th',
  'vi',
  'hi',
  'id',
  'it',
  'ru',
  'el',
  'tr',
  'he',
  'nl',
  'pl',
  'cs',
  'uk',
  'fa',
  'sv',
  'ur',
  'da',
  'ms',
  'ta',
  'sw',
  'bn',
  'tl',
  'mi',
  'hy',
  'hu',
  'sr',
  'gu',
  'ro',
  'zu',
  'kk',
  'ml',
  'yue',
  'ca',
  'eu',
  'fil',
  'af',
  'yo',
  'mr',
  'am',
  'ne',
  'pa',
  'te',
  'kn',
  'km',
  'lo',
  'my',
  'si',
  'fi',
  'no',
]
const names = (locale) => {
  const dn = new Intl.DisplayNames([locale], { type: 'language' })
  return new Map(CODES.map((code) => [code, /** @type {string} */ (dn.of(code))]))
}
const EN_NAMES = names('en')
const FR_NAMES = names('fr')
const ZH_NAMES = names('zh')

/**
 * English and French names that are also a people's or a country's adjective ("French
 * toast", "japonais" for a style): a bare tag with one of them is a language tag only for
 * the template's own language or when its Chinese tags name that language.
 */
const AMBIGUOUS = new Set([
  'en',
  'fr',
  'es',
  'de',
  'it',
  'pt',
  'nl',
  'pl',
  'cs',
  'ru',
  'ja',
  'ko',
  'zh',
  'th',
  'vi',
  'id',
  'ms',
  'el',
  'tr',
  'fa',
  'uk',
  'sv',
  'da',
  'hu',
  'sr',
  'hy',
  'ca',
  'eu',
  'fil',
  'mi',
  'ar',
  'he',
  'ta',
  'fi',
  'no',
  'ro',
  'kk',
  'my',
  'lo',
  'km',
])

/** Chinese names of a language: the spoken one (-yu) and the written one (-wen) */
function zhForms(code) {
  const name = /** @type {string} */ (ZH_NAMES.get(code))
  return name.endsWith('语') ? [name, `${name.slice(0, -1)}文`] : [name]
}
const ZH_EXTRA = [
  '繁体中文',
  '简体中文',
  '繁體中文',
  '繁体字',
  '简体字',
  '繁体汉字',
  '简体汉字',
  '中文',
  '汉语',
  '普通话',
  '国语',
  '华语',
  '粤语',
  '广东话',
  '闽南语',
  '台语',
  '韩国语',
  '朝鲜语',
  '印尼语',
  '印尼文',
  '谚文',
  '韩文字母',
  '假名',
  '平假名',
  '片假名',
  '天城文',
  '西里尔字母',
  '汉字',
]
/** Chinese language and script names, longest first */
const ZH_LANG = [...new Set([...CODES.flatMap(zhForms), ...ZH_EXTRA])].sort(
  (a, b) => b.length - a.length,
)
/** English names that only ever name a language or a script */
const EN_ONLY_LANG = [
  'Traditional Chinese',
  'Simplified Chinese',
  'Mandarin',
  'Mandarin Chinese',
  'Cantonese',
  'Hangul',
  'Hangeul',
  'Kanji',
  'kanji',
  'Hanzi',
  'hanzi',
  'Kana',
  'kana',
  'Hiragana',
  'hiragana',
  'Katakana',
  'katakana',
  'Devanagari',
  'Cyrillic',
  'Farsi',
  'te reo Māori',
  'Te Reo Māori',
  'te reo',
  'Bahasa',
  'Bahasa Indonesia',
  'Bahasa Melayu',
  'Castilian',
  'Ethiopic',
  'Ge’ez',
  "Ge'ez",
]
const FR_ONLY_LANG = [
  'chinois traditionnel',
  'chinois simplifié',
  'mandarin',
  'cantonais',
  'hangeul',
  'hangul',
  'kanji',
  'kana',
  'hiragana',
  'katakana',
  'devanagari',
  'cyrillique',
  'farsi',
  'te reo maori',
  'te reo māori',
]
const lower = (s) => s.toLocaleLowerCase('fr')
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A tag that names a language: its code, or 'script' for a script or a Chinese script */
function tagLanguage(tag, ml) {
  if (ml === 'en') {
    if (EN_ONLY_LANG.includes(tag)) return 'script'
    for (const [code, name] of EN_NAMES) if (tag === name) return code
    if (tag === 'Malay' || tag === 'Māori' || tag === 'Maori') return tag === 'Malay' ? 'ms' : 'mi'
    return null
  }
  if (ml === 'fr') {
    const t = lower(tag)
    if (FR_ONLY_LANG.includes(t)) return 'script'
    for (const [code, name] of FR_NAMES) if (t === lower(name)) return code
    return null
  }
  if (ZH_EXTRA.includes(tag)) return 'script'
  for (const code of CODES) if (zhForms(code).includes(tag)) return code
  return null
}

/**
 * Whether a template's subject is a language (a lesson, a class, a script): it keeps its
 * language words. Language-learning tags decide; a few templates about a script's letters
 * are named in LANGUAGE_SUBJECTS.
 */
const LEARNING =
  /\blanguage (learning|class|school|lesson|course|education|study|tutor|flashcard|cafe|café|exchange)\b|-language lesson\b|^language$|\b(JLPT|HSK|TOPIK|DELF|DELE)\b/i
export const LANGUAGE_SUBJECTS = new Set([
  'certificate-local1000-korea-hanji-minhwa-calligraphy-g20857',
  'logo-local1000-hieut-modular-g20429',
  'vertical-post-gyeol-letter-play-g9055',
  'presentation-dar-al-harf-ink-review-g7124',
  'quote-hangul-spring-bloom',
  'quote-literary-quote-kawaii-pastel-g697',
  'certificate-greek-meander',
  'website-one-word-closer-g33507',
  'website-listening-courtyard-brno-g32416',
  'worksheet-ten-characters-a-day-g45052',
  'video-small-hook-apostrophes-speech-marks-g44117',
  'video-garderobe-der-die-das-g44067',
  'video-sonnet-fourteen-drawers-g44154',
  'video-babelboot-pont-de-mots-g44221',
  'mobile-video-sprakcafe-sockerbitar-g44234',
])
export function isLanguageSubject(t) {
  return LANGUAGE_SUBJECTS.has(t.id) || t.tags.some((tag) => LEARNING.test(tag))
}

// ---------- tags ----------

const EN_VARIETY =
  /^(?:Brazilian|European|Angolan|Angola|Swiss(?: Standard)?|Belgian|Mexican|Argentine|India|Indian|US|UK|British|American|Canadian|Irish|Scottish|Australian|Nigerian|Kenyan|Jamaican|South African|Quebec|Québécois) /
const EN_LETTERING = /^(?:handwritten|rounded|pointed|large|oversized|industrial) /
/**
 * What follows a language name in an English tag when the tag only says the document is in
 * that language ("Arabic website", "Hindi worksheet", "Greek headline"); a tag with
 * anything else keeps it ("Thai food", "Chinese New Year").
 */
const EN_DOC =
  /^(?:(?:A4 |two-page |open-house |tri-fold |printable |adult |maths |monthly |weekly |lunch |wardrobe |table |community |food |tasting |host |participation |invitation |proposal |planning |coordinator |information |festival |writing |styling |stationery |mending |shopping |photography |learning |workshop |journey |hands-on |bookkeeping |volunteer |sport-season |quarterly |creative |seed |conference |thesis |research |brand |event |project |product |neighbourhood |reading |exhibition |travel |annual |fundraising |science |botany |adult |design |field )?(?:website|app|worksheet|case study|brochure|letter|résumé|resume|resume example|newsletter|email|flyer|banner|poster|invitation|certificate|calendar|planner|presentation|proposal|pitch|programme|guide|guidelines|itinerary|portfolio|report|defence|talk|lecture|announcement|business card|logo|identity|wordmark|letterhead|journal|review|onboarding|appeal|launch|findings|plan|notebook|reel|video|story|editorial|typography|type|lettering|hand lettering|brush lettering|handwriting|headline|headlines|headings|display|serif|glyph|quote|quotation|glosses|RTL|workshop|preparation|visits|salon|lesson|course|organiser|workflow|greeting|bookkeeping workshop|event|education|academy|exhibition|identity)$)/

/** A tag without its language words, '' to drop it, or null to keep it as it is */
function cleanCompoundTag(tag, ml, langWord) {
  if (ml === 'en') {
    const m = new RegExp(
      `^(.*?)\\b(${langWord})(?:-language)?(?:( and |[-–/ ]| & )(${langWord}))?(?: (.+))?$`,
    ).exec(tag)
    if (!m) return null
    const [, before, , pair, , rest] = m
    if (pair) return rest && EN_DOC.test(rest) ? rest : rest ? null : ''
    if (!before && !rest) return ''
    if (before && EN_VARIETY.test(before + ' ') && !rest) return ''
    if (before && EN_VARIETY.test(before + ' ') && rest && EN_DOC.test(rest)) return rest
    if (before && EN_LETTERING.test(before + ' ')) return rest ? `${before.trim()} ${rest}` : ''
    if (!before && rest && EN_DOC.test(rest)) return rest
    return null
  }
  if (ml === 'fr') {
    // the Polish poster school (en "polish poster") is a design style, not a poster in Polish
    if (/^affiches? polonaises?$/i.test(tag)) return null
    // "site en arabe", "présentation en chinois", "portugais du Brésil", "typographie thaïe"
    const en = new RegExp(`^(.+?) (?:en|de langue) (?:${langWord})(?: \\S+)?$`, 'i').exec(tag)
    if (en) return en[1]
    if (new RegExp(`^(?:${langWord}) (?:du |de la |de l’|de l'|d’|d'|de )[A-ZÉÈ]`, 'i').test(tag))
      return ''
    const after = new RegExp(
      `^(typographie|lettrage|écriture|titres?|caractères|calligraphie|police|cv|site|application|annonce|affiche|présentation|proposition|conférence|événement|dépliant|fiche|lettre|menu) (?:${langWord})s?$`,
      'i',
    ).exec(tag)
    if (after && !/^menu$/i.test(after[1])) return after[1]
    if (new RegExp(`^(?:${langWord}) et (?:${langWord})$`, 'i').test(tag)) return ''
    return null
  }
  return null
}

/** French adjective forms of a language name: chinois, chinoise(s), coréen(ne)(s)… */
function frForms(name) {
  const n = lower(name)
  const forms = new Set([n, `${n}s`, `${n}e`, `${n}es`])
  if (n.endsWith('en')) forms.add(`${n}ne`).add(`${n}nes`)
  if (n === 'grec') forms.add('grecque').add('grecques')
  if (n === 'thaï') forms.add('thaïe').add('thaïes').add('thaïlandais').add('thaïlandaise')
  if (n === 'hébreu') forms.add('hébraïque').add('hébraïques')
  return [...forms]
}
const FR_LANG_WORD = [...new Set([...FR_NAMES.values()].flatMap(frForms).concat(FR_ONLY_LANG))]
  .sort((a, b) => b.length - a.length)
  .map(esc)
  .join('|')
const EN_LANG_WORD = [
  ...new Set([...EN_NAMES.values(), ...EN_ONLY_LANG, 'Malay', 'Māori', 'Maori']),
]
  .sort((a, b) => b.length - a.length)
  .map(esc)
  .join('|')

/** zh: a tag that names a language plus a document ("Arabic website"), without the language */
function cleanZhCompound(tag) {
  for (const word of ZH_LANG) {
    const i = tag.indexOf(word)
    if (i < 0) continue
    const before = tag.slice(0, i)
    const after = tag.slice(i + word.length)
    // "Maori culture", "centred text", "daily quotes": not a language name
    if (/^[化明学]/.test(after) && word.endsWith('文')) return null
    if (word === '日语' && /[每节今]$/.test(before)) return null
    if (word === '中文' && /[居其之]$/.test(before)) return null
    // "Indian English", "Brazilian Portuguese": a variety of the language
    if (
      !after &&
      /^(巴西|欧洲|安哥拉|印度|加拿大|瑞士|瑞士标准|比利时|墨西哥|阿根廷|美国|美式|英国|英式|爱尔兰|苏格兰|澳洲|澳大利亚|尼日利亚|肯尼亚|南非|牙买加|魁北克)$/.test(
        before,
      )
    )
      return ''
    // "Arabic and English", "Hebrew and English"
    if (!before && new RegExp(`^(与|和|、|/)(${ZH_LANG.join('|')})$`).test(after)) return ''
    if (
      !before &&
      after &&
      !/^(课|教|学|字母|语法|发音|习语|会话|口语|词汇|书法|与|和)/.test(after)
    )
      return after
    if (/^(手写|圆润|工业感|大字|超大)$/.test(before)) return after ? before + after : ''
    return null
  }
  return null
}

/**
 * The language codes a template's tags name as languages: its own language, and every
 * language its Chinese tags name (fayu is the language; faguo, France, and fashi, French-style, are not).
 */
function taggedLanguages(t, own) {
  const codes = new Set([own])
  for (const tag of t.i18n?.zh?.tags ?? []) {
    const code = tagLanguage(tag, 'zh')
    if (code && code !== 'script') codes.add(code)
  }
  return codes
}

/**
 * The tag edits of one metadata language: `{ index, tag, to }` with `to` '' to delete,
 * a cleaned tag, or null when the tag must be reworded by a translator.
 */
export function tagEdits(t, ml, own) {
  const tags = ml === 'en' ? t.tags : t.i18n?.[ml]?.tags
  if (!Array.isArray(tags) || isLanguageSubject(t)) return []
  const langs = taggedLanguages(t, own)
  const edits = []
  const kept = new Set()
  tags.forEach((tag, index) => {
    if (typeof tag !== 'string') return
    const code = tagLanguage(tag.trim(), ml)
    if (code) {
      const languageTag =
        ml === 'zh' || code === 'script' || !AMBIGUOUS.has(code) || langs.has(code)
      if (languageTag) edits.push({ index, tag, to: '' })
      else kept.add(lower(tag))
      return
    }
    const to =
      ml === 'zh'
        ? cleanZhCompound(tag)
        : cleanCompoundTag(tag, ml, ml === 'en' ? EN_LANG_WORD : FR_LANG_WORD)
    // a tag that is left with only a script's name ("Japanese kanji") goes too
    if (to !== null && to !== tag)
      edits.push({ index, tag, to: to && tagLanguage(to, ml) ? '' : to })
    else kept.add(lower(tag))
  })
  // a cleaned tag the list already has, or has twice, goes
  for (const e of edits)
    if (e.to) {
      if (kept.has(lower(e.to))) e.to = ''
      else kept.add(lower(e.to))
    }
  return edits
}

// ---------- descriptions ----------

const ZH_LANG_RE = ZH_LANG.map(esc).join('|')
const ZH_CHAIN = new RegExp(
  `(?:(?:繁体|简体)(?=中文|字))?(?:${ZH_LANG_RE})(?:(?:与|和|及|、|/|或|加)(?:${ZH_LANG_RE}))*`,
  'g',
)
/** words before a language name that make it the object of a verb: the sentence needs rewording */
const ZH_VERB_BEFORE = /(用|说|讲|学|教|译成|写成|全为|均为|兼|夹杂|混合|[中英日韩汉])$/
const ZH_STOP_AFTER =
  /^(课|教学|教师|老师|学习|学校|字母|语法|发音|词汇|会话|口语|书法|与|和|及|、|或|对照|写成|书写|撰写|呈现|表述|为主|记录|说明|整理|标注|讲述|介绍|版(?![式面画型])|翻译|译|的|[，。、；：！？）”」]|$)/

/** zh: the description without its language names, or null when it needs rewording */
function cleanZh(text) {
  let out = ''
  let last = 0
  let flagged = false
  for (const m of text.matchAll(ZH_CHAIN)) {
    const word = m[0]
    const start = m.index
    const end = start + word.length
    const before = text.slice(0, start)
    let after = text.slice(end)
    const single = ZH_LANG.includes(word)
    // not a language: culture, civilisation or literature after X-wen; "daily quotes";
    // "calligraphy diploma"; "the text in it"
    if (single && word.endsWith('文') && /^[化明学献物凭案艺本件]/.test(after)) continue
    if (
      /^日[语文]/.test(word) &&
      /[每节今昨明生假周末纪一当首全多半终度月佳吉好抗工时逐元年寒前后次翌]$/.test(before)
    )
      continue
    if (word === '法文' && /[书语方手算宪画刀魔做说用司立违合笔技]$/.test(before)) continue
    if (word === '英文' && /精$/.test(before)) continue
    if (word === '中文' && /[其之面页图集当空画框栏卡居]$/.test(before)) continue
    if (word === '国语' && /[外各两德法英美韩泰中]$/.test(before)) continue
    if (word === '汉字') {
      flagged = true
      continue
    }
    // "a Traditional Chinese invitation" with a measure word: the name and its "de" go
    if (/^的/.test(after) && /一[张份个套款幅]$/.test(before)) {
      out += text.slice(last, start)
      last = end + 1
      continue
    }
    // "Hebrew and English bilingual": keep the bilingual, drop the names
    const bilingual = /^双语/.test(after)
    if (!bilingual && (!single || ZH_VERB_BEFORE.test(before) || ZH_STOP_AFTER.test(after))) {
      flagged = true
      continue
    }
    out += text.slice(last, start)
    // "a Tamil 2026 calendar": no space is left between Chinese and what follows
    last = end + (/^ /.test(after) && /\p{Script=Han}$/u.test(before) ? 1 : 0)
  }
  out += text.slice(last)
  if (out === text) return flagged ? null : text
  if (/[与和及、]{2}|，，|^[，、]|一[张份个套款](?=[，。])/.test(out)) return null
  return flagged ? { text: out, partial: true } : out
}

const FR_REGIONAL =
  '(?: (?:traditionnel|simplifié|standard|du Brésil|brésilien|européen|d’Europe|indien|d’Inde|britannique|américain|canadien|québécois|mexicain|argentin|suisse|belge|kényan|nigérian|australien|irlandais|écossais|sud-africain|jamaïcain|angolais))?'
const FR_EN_PHRASE = new RegExp(
  `(?:,? (?:rédigée?s?|écrite?s?|composée?s?|libellée?s?|présentée?s?|entièrement|tout|toute))? (?:en|de langue) (?:${FR_LANG_WORD})${FR_REGIONAL}(?:(?: et|,| ou) (?:en )?(?:${FR_LANG_WORD})${FR_REGIONAL})*(?=[ ,.;:!?)»–—]|$)`,
  'gi',
)
const FR_NOUN_ADJ = new RegExp(
  `\\b(textes?|lettrages?|typographies?|titres?|écritures?|inscriptions?|intitulés?|légendes?|libellés?|en-têtes?|(?<!\\ben )caractères) (?:${FR_LANG_WORD})(?: (?:traditionnel|simplifié)(?:le)?s?)?(?=[ ,.;:!?)»–—]|$)`,
  'gi',
)
// "un site anglophone", "un site chinois traditionnel"
const FR_ADJ = new RegExp(
  ` (?:(?:anglo|franco|germano|luso|hispano|arabo)phones?|chinoise?s? (?:traditionnel|simplifié)(?:le)?s?)(?=[ ,.;:!?)»–—]|$)`,
  'gi',
)
const FR_FLAG = new RegExp(
  `\\b(francophone|anglophone|hispanophone|germanophone|lusophone|arabophone|chinois traditionnel|chinois simplifié|caractères (?:${FR_LANG_WORD})|(?:${FR_LANG_WORD}) et (?:${FR_LANG_WORD}))\\b`,
  'i',
)

/** fr: the description without its language phrases, or null when it needs rewording */
function cleanFr(text) {
  const out = text
    .replace(FR_EN_PHRASE, '')
    .replace(FR_NOUN_ADJ, '$1')
    .replace(FR_ADJ, '')
    // "de Đức Minh, en vietnamien, l’énergie…"
    .replace(/,,/g, ',')
  const flagged = FR_FLAG.test(out)
  if (out === text) return flagged ? null : text
  return flagged ? { text: out, partial: true } : out
}

const EN_LANG_RE = `(?:Traditional |Simplified )?(?:${EN_LANG_WORD})`
// a font's name keeps its script ("IBM Plex Sans Thai", "Noto Kufi Arabic")
const EN_PAIR = `(?<!(?:Sans|Serif|Kufi|Naskh|Nastaliq|Mono|Noto|Plex|Rounded|Looped|Display) )${EN_LANG_RE}(?:(?:,? and |, |-and-|[-–/ ]| & )${EN_LANG_RE})*`
/** "a"/"an" for the word that now follows it */
const article = (a, next) => {
  const an = /^[aeiou]/i.test(next) && !/^(?:uni|use|usu|eu|one)/i.test(next)
  return (a[0] === 'A' ? 'A' : 'a') + (an ? 'n' : '')
}
// at the start of a sentence the next word takes the capital (CAP marks where)
const CAP = '\u0001'
const withArticle = (match, a, next, offset, text) =>
  a ? `${article(a, next)} ` : /(?:^|[.!?] )$/.test(text.slice(0, offset)) ? CAP : ''
// lettering that is the subject ("an Arabic calligraphy biennale", "a Chinese typography
// lesson") keeps its language
const EN_DOC_WORDS =
  '(?:display |brush |hand-|hand |serif |sans |vertical |bold |condensed |calligraphic )?(?:headlines?|headings?|lettering|typography|type|copy|text|script|wordmarks?|titles?|captions?|labels?|glyphs?|calligraphy|handwriting|signage|wording|subtitles?|annotations?)\\b(?! (?:lesson|class|course|workshop|biennale|festival|exhibition|school|tutor))'
const EN_PHRASES = [
  // "a French-language poster", "an English-language guide"
  [new RegExp(`\\b(?:([Aa]n?) )?${EN_PAIR}-language (?=(\\w))`, 'g'), withArticle],
  // "written in Japanese", "in Spanish and English"
  [
    new RegExp(
      `(?:,? (?:written|set|lettered|worded|printed|presented|typeset|composed|rendered|delivered|told|entirely|all))? in ${EN_PAIR}(?=[ ]?[,.;:—–)]| (?:with|for|on|that|where|to|from|about|at|across|under|over|beside|around|by|and|framed|set|so|while)\\b|$)`,
      'g',
    ),
    () => '',
  ],
  // "a bold Japanese headline", "Traditional Chinese lettering"; not "Ethiopic and English
  // headings", which needs rewording
  [
    new RegExp(
      `(?<!\\b[A-Z][\\w’']+ (?:and|or|&) )\\b(?:([Aa]n?) )?${EN_PAIR} (?=(${EN_DOC_WORDS}))`,
      'g',
    ),
    withArticle,
  ],
  // "A Simplified Chinese family-listening document", "a Traditional-Chinese headline"
  [
    new RegExp(`\\b(?:([Aa]n?) )?(?:Traditional|Simplified)[- ]Chinese (?=(\\w))`, 'g'),
    withArticle,
  ],
]
const EN_FLAG = new RegExp(
  `\\b(?:Traditional|Simplified)[- ]Chinese\\b|\\b(?:${EN_LANG_WORD})-language\\b|\\bin (?:${EN_LANG_WORD})\\b|\\b(?:${EN_LANG_WORD}) characters\\b|${EN_PAIR} ${EN_DOC_WORDS}`,
)

/** en: the description without its language phrases, or null when it needs rewording */
function cleanEn(text) {
  let out = text
  for (const [re, to] of EN_PHRASES) out = out.replace(re, to)
  out = out.replace(new RegExp(`${CAP}(.)`, 'gu'), (_, c) => c.toUpperCase())
  const flagged = EN_FLAG.test(out)
  if (out === text) return flagged ? null : text
  return flagged ? { text: out, partial: true } : out
}

const DESCRIPTION = { en: cleanEn, fr: cleanFr, zh: cleanZh }

/**
 * A description's edit: `{ to }` with its cleaned text, `{ to, partial: true }` when part
 * is left for a translator, `{ to: null }` when all of it is, or null when it has none.
 */
export function descriptionEdit(t, ml) {
  const text = ml === 'en' ? t.description : t.i18n?.[ml]?.description
  if (typeof text !== 'string' || isLanguageSubject(t)) return null
  const result = DESCRIPTION[ml](text)
  if (result === text) return null
  if (result === null) return { to: null }
  if (typeof result === 'object') return { to: result.text, partial: true }
  return { to: result }
}

// ---------- the catalogue ----------

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PATHS = { en: [], fr: ['i18n', 'fr'], zh: ['i18n', 'zh'] }

/**
 * Every template's edits, with the text written back when `write` is set.
 */
export function scan(
  {
    root = ROOT,
    write = false,
    families,
  } = /** @type {{ root?: string, write?: boolean, families?: Record<string, { subsets: string[] }> }} */ ({}),
) {
  families ??= JSON.parse(
    readFileSync(join(root, '..', 'fonts', 'hosted', 'manifest.json'), 'utf8'),
  ).families
  const report = []
  for (const file of readdirSync(join(root, 'templates'))
    .filter((f) => f.endsWith('.json'))
    .sort()) {
    const path = join(root, 'templates', file)
    let text = readFileSync(path, 'utf8')
    const t = JSON.parse(text)
    const own = detectTemplateLanguage(
      t,
      /** @type {Record<string, { subsets: string[] }>} */ (families),
    )
    const entry = {
      id: t.id,
      lang: own,
      tags: /** @type {({ ml: string } & ReturnType<typeof tagEdits>[number])[]} */ ([]),
      descriptions:
        /** @type {({ ml: string, from: string } & NonNullable<ReturnType<typeof descriptionEdit>>)[]} */ ([]),
    }
    for (const ml of ['en', 'fr', 'zh']) {
      const edits = tagEdits(t, ml, own)
      for (const e of edits) entry.tags.push({ ml, ...e })
      const d = descriptionEdit(t, ml)
      if (d) {
        const before = ml === 'en' ? t.description : t.i18n[ml].description
        entry.descriptions.push({ ml, from: before, ...d })
      }
      if (!write) continue
      if (d?.to) text = setAt(text, [...PATHS[ml], 'description'], d.to)
      // from the last index, so earlier indexes stay valid
      for (const e of [...edits].sort((a, b) => b.index - a.index)) {
        const at = [...PATHS[ml], 'tags', e.index]
        text = e.to ? setAt(text, at, e.to) : deleteAt(text, at)
      }
    }
    if (entry.tags.length || entry.descriptions.length) report.push(entry)
    if (write) writeFileSync(path, text)
  }
  return report
}

/** The descriptions a translator still has to reword (after `--write`). */
export function leftForTranslators(report) {
  return report.flatMap((e) =>
    e.descriptions
      .filter((d) => d.to === null || d.partial)
      .map((d) => ({ id: e.id, ml: d.ml, description: d.to ?? d.from })),
  )
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const write = process.argv.includes('--write')
  const report = scan({ write })
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(report, null, 1))
  } else {
    const count = (f) => report.reduce((n, e) => n + f(e), 0)
    const left = leftForTranslators(report)
    for (const e of left) console.log(`${e.id} [${e.ml}] ${e.description}`)
    console.log(
      `${write ? 'changed' : 'to change'}: ${report.length} templates, ` +
        `${count((e) => e.tags.length)} tags, ` +
        `${count((e) => e.descriptions.filter((d) => d.to).length)} descriptions; ` +
        `left for translators: ${left.length} descriptions`,
    )
  }
}
