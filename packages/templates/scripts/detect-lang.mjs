// SPDX-License-Identifier: MIT
// From the design editor (MIT, same author as GladOffice); see NOTICE.
/**
 * Deterministic language detection for template text (no models, no network).
 *
 * 1. The dominant writing system decides most languages outright (Arabic
 *    script → ar/fa/ur, Han → zh/ja, Hangul → ko, Devanagari → hi …).
 * 2. Latin, Cyrillic and Arabic scripts are split further by frequent function
 *    words and letters that only one language uses.
 *
 * Returns an ISO 639-1 code, or 'und' when there is too little text to tell.
 */

const HAN = /\p{Script=Han}/u
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u
// Japanese forms, distinct from the corresponding modern Chinese spellings.
const JAPANESE_FORMS = /[働峠込榊畑辻栃畠匂塀躾鰯枠黒円図売駅発読気楽桜辺塩歯関広渋沢瀬浜]/u

/** @type {[string, RegExp][]} */
const SCRIPTS = [
  ['latin', /[A-Za-zÀ-ɏḀ-ỿ]/],
  ['cyrillic', /[Ѐ-ӿ]/],
  ['greek', /[Ͱ-Ͽ]/],
  ['arabic', /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/],
  ['hebrew', /[֐-׿]/],
  ['devanagari', /[ऀ-ॿ]/],
  ['bengali', /[ঀ-৿]/],
  ['gurmukhi', /[਀-੿]/],
  ['gujarati', /[઀-૿]/],
  ['tamil', /[஀-௿]/],
  ['telugu', /[ఀ-౿]/],
  ['kannada', /[ಀ-೿]/],
  ['malayalam', /[ഀ-ൿ]/],
  ['sinhala', /[඀-෿]/],
  ['thai', /[฀-๿]/],
  ['lao', /[຀-໿]/],
  ['myanmar', /[က-႟]/],
  ['georgian', /[Ⴀ-ჿ]/],
  ['hangul', /[ᄀ-ᇿ㄰-㆏가-힯]/],
  ['ethiopic', /[ሀ-፿]/],
  ['khmer', /[ក-៿]/],
  ['kana', KANA],
  ['han', HAN],
  ['armenian', /[԰-֏]/],
]

const SCRIPT_LANG = {
  greek: 'el',
  hebrew: 'he',
  devanagari: 'hi',
  bengali: 'bn',
  gurmukhi: 'pa',
  gujarati: 'gu',
  tamil: 'ta',
  telugu: 'te',
  kannada: 'kn',
  malayalam: 'ml',
  sinhala: 'si',
  thai: 'th',
  lao: 'lo',
  myanmar: 'my',
  georgian: 'ka',
  hangul: 'ko',
  ethiopic: 'am',
  khmer: 'km',
  armenian: 'hy',
}

/** frequent function words; each hit scores 1 */
const LATIN_WORDS = {
  en:
    'the and of to in for with your you our is are on at by from this that we it be will an as all more new about my me or not can get now up out one day time year just into has have was who how what when where join free book call visit learn every' +
    ' sale off shop today night week store best hours services consulting coffee freshly baked daily helping teams better building useful calm introducing sound slow mornings good private seasonal cooked home landscape garden strength licensed insured residential commercial protecting since exams advisor wealth wedding birthday party welcome meet read proud handmade opening launch coming soon back gaming plays uploads',
  fr: 'le la les des et du de un une pour avec vous nous est dans sur au aux par votre nos ce cette sont qui en plus',
  es: 'el la los las y de del que en para con por una un es su tu nuestro nuestra más al como sus este esta',
  pt: 'o a os as e de do da dos das que em para com por uma um é seu sua nosso nossa mais ao não no na',
  de: 'der die das und ist mit für von zu den dem ein eine auf im sie wir ihr nicht auch des bei aus unser',
  it: 'il lo la gli le e di del della che per con un una è nel nella al alla dei delle sono più tuo nostro',
  nl: 'de het een en van voor met op is in je jouw ons onze zijn wij bij aan naar te uit meer',
  sv: 'och att det som en är av för med till på den har vi om ett ni vår våra från',
  da: 'og at det som en er af for med til på den har vi om et jeres vores fra',
  nb: 'og at det som en er av for med til på den har vi om et deres vår våre fra ikke',
  fi: 'ja on se että ei kun myös tai ovat mutta sinun meidän kanssa jossa',
  pl: 'i w z na do nie się jest to że dla od po jak oraz przez twój nasz',
  cs: 'a v je na se s z do že to pro jako od po tak jsou náš váš',
  tr: 've bir bu için ile da de çok daha gibi olan sizin bizim her en',
  id: 'dan yang di ke dari untuk dengan ini itu kami kamu anda pada adalah akan sejak hingga pukul oleh atau juga baru kita resmi selamat bulan setiap',
  vi: 'và của cho với là các một những được trong có không này tại',
  ro: 'și în de la cu pe din pentru este o un care mai nostru vostru',
  hu: 'a az és hogy egy van nem is meg ez azt vagy mint',
  sw: 'na ya wa kwa za ni la katika hii kwenye pamoja',
  tl: 'ang ng sa mga at na ay para kay ni ito',
}

/** letters (nearly) exclusive to one language; each occurrence scores 2 */
const LATIN_LETTERS = {
  vi: /[ạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹđ]/g,
  pl: /[ąęłńśźż]/g,
  cs: /[ěřůť]/g,
  tr: /[ğış]/g,
  ro: /[șțş]/g,
  hu: /[őű]/g,
  de: /[ßäöü]/g,
  es: /[ñ¿¡]/g,
  pt: /[ãõ]/g,
  fr: /[èêëœçà]/g,
  da: /[æø]/g,
  sv: /[äö]/g,
}

const WORD_SETS = Object.fromEntries(
  Object.entries(LATIN_WORDS).map(([k, v]) => [k, new Set(v.split(' '))]),
)

/** All text strings in a template, placeholders and numbers stripped. */
export function templateText(template) {
  const out = []
  const visit = (els) => {
    for (const el of els) {
      if (el.type === 'text') out.push(el.text)
      else if (el.type === 'group') visit(el.children)
    }
  }
  for (const p of template.pages) visit(p.elements)
  return out.join('\n').replace(/\{\{[^}]*\}\}/g, ' ')
}

/**
 * A family made for Japanese: it has kana and no Chinese subset. A pan-CJK family (LXGW
 * WenKai GB, Resource Han Rounded) draws Chinese text too, so it says nothing.
 */
const isJapaneseFont = (subsets) =>
  subsets.includes('japanese') && !subsets.some((s) => s.startsWith('chinese-'))

/** The authored language, or detection using visible copy and its hosted fonts. */
export function detectTemplateLanguage(template, families) {
  if (template.lang) return template.lang.toLowerCase().split('-')[0]
  const japaneseFont = (els) =>
    els.some((el) =>
      el.type === 'group'
        ? japaneseFont(el.children)
        : el.type === 'text' &&
          HAN.test(el.text.replace(/\{\{[^}]*\}\}/g, ' ')) &&
          isJapaneseFont(families[el.fontFamily]?.subsets ?? []),
    )
  return detectLanguage(
    templateText(template),
    template.pages.some((p) => japaneseFont(p.elements)),
  )
}

function latinLang(text) {
  // emails, URLs and handles are not prose ("studio.com" is not Portuguese "com")
  const lower = text
    .toLowerCase()
    .replace(/\S+@\S+|https?:\/\/\S+|www\.\S+|[\w-]+\.[a-z]{2,}(\/\S*)?|@\w+/g, ' ')
  // one-letter tokens (calendar day initials, monograms, "a"/"o"/"e") only add noise
  const words = (lower.match(/[a-zÀ-ɏḀ-ỿ]+/g) ?? []).filter((w) => w.length > 1)
  if (words.length < 3) return 'und'
  const scores = {}
  for (const [lang, set] of Object.entries(WORD_SETS)) {
    let n = 0
    for (const w of words) if (set.has(w)) n++
    scores[lang] = n
  }
  for (const [lang, re] of Object.entries(LATIN_LETTERS)) {
    scores[lang] = (scores[lang] ?? 0) + (lower.match(re)?.length ?? 0) * 2
  }
  const [best, bestScore] = Object.entries(scores).sort((a, b) => b[1] - a[1])[0]
  if (bestScore < 2) return 'und'
  return best
}

function cyrillicLang(text) {
  if (/[іїєґ]/i.test(text)) return 'uk'
  if (/[ђјљњћџ]/i.test(text)) return 'sr'
  if (/[ўі]/i.test(text)) return 'be'
  if (/[әғқңөұүһі]/i.test(text)) return 'kk'
  return 'ru'
}

function arabicLang(text) {
  if (/[ےٹڈڑں]/.test(text)) return 'ur'
  if (/[پچژگ]/.test(text) && /ی/.test(text)) return 'fa'
  return 'ar'
}

export function detectLanguage(text, japaneseFont = false) {
  const counts = {}
  let total = 0
  for (const ch of text) {
    for (const [name, re] of SCRIPTS) {
      if (re.test(ch)) {
        counts[name] = (counts[name] ?? 0) + 1
        total++
        break
      }
    }
  }
  const japanese = !!counts.kana || JAPANESE_FORMS.test(text) || japaneseFont
  if (total < 4) return japanese ? 'ja' : 'und'
  // Kanji and kana belong to the same Japanese text, including bilingual designs.
  const count = (name) =>
    japanese && ['han', 'kana'].includes(name)
      ? (counts.han ?? 0) + (counts.kana ?? 0)
      : (counts[name] ?? 0)
  // CJK characters carry a word each; weigh them up against alphabetic letters
  const weight = (name) => count(name) * (['han', 'kana', 'hangul'].includes(name) ? 3 : 1)
  const ranked = Object.keys(counts)
    .filter((name) => count(name) >= 4)
    .sort((a, b) => weight(b) - weight(a))
  for (const top of ranked) {
    const lang = scriptLanguage(top, text, japanese)
    // e.g. a Hebrew card with an English street address: the Latin part is
    // too thin to call, so the next script decides
    if (lang !== 'und') return lang
  }
  return 'und'
}

function scriptLanguage(script, text, japanese) {
  if (script === 'han' || script === 'kana') {
    return japanese ? 'ja' : 'zh'
  }
  if (script === 'latin') return latinLang(text)
  if (script === 'cyrillic') return cyrillicLang(text)
  if (script === 'arabic') return arabicLang(text)
  return SCRIPT_LANG[script] ?? 'und'
}

/** Empty image frames the user is expected to fill */
export function photoCount(template) {
  let n = 0
  const visit = (els) => {
    for (const el of els) {
      if (el.type === 'image' && !el.src) n++
      else if (el.type === 'group') visit(el.children)
    }
  }
  for (const p of template.pages) visit(p.elements)
  return n
}

/** image elements that already carry artwork (asset:/data:) */
export function imageCount(template) {
  let n = 0
  const visit = (els) => {
    for (const el of els) {
      if (el.type === 'image' && el.src) n++
      else if (el.type === 'group') visit(el.children)
    }
  }
  for (const p of template.pages) visit(p.elements)
  return n
}

/**
 * Kinds of the artwork a template carries (photo, illustration, graphic…), read from
 * the asset manifest through `kindOf(name)`; pictures that are not assets have none.
 */
export function artworkKinds(template, kindOf) {
  const kinds = new Set()
  const visit = (els) => {
    for (const el of els) {
      if (el.type === 'image' && el.src?.startsWith('asset:')) {
        const kind = kindOf(el.src.slice('asset:'.length))
        if (kind) kinds.add(kind)
      } else if (el.type === 'group') visit(el.children)
    }
  }
  for (const p of template.pages) visit(p.elements)
  return kinds
}

/**
 * The page kinds that tell what a template holds (docs/spec/template-semantics.md, Page
 * roles › Search): deck pages, site pages and sections, app screens by their `role` and
 * `section`; the ones most templates have or that say nothing alone are left out.
 */
const TELLING_KINDS = new Set(
  (
    'agenda timeline stats quote comparison team about services pricing blog contact ' +
    'features gallery testimonial faq onboarding profile settings'
  ).split(' '),
)

/** A template's telling page kinds, in first-seen order. */
export function pageKinds(template) {
  const kinds = new Set()
  const take = (kind) => kind && TELLING_KINDS.has(kind) && kinds.add(kind)
  const visit = (els) => {
    for (const el of els ?? []) {
      if (el.role === 'section') take(el.section)
      if (el.type === 'group') visit(el.children)
    }
  }
  for (const p of template.pages) {
    take(p.role)
    visit(p.elements)
  }
  return [...kinds]
}

/** right-to-left languages (the ones detectLanguage returns and other common ones) */
const RTL_LANGS = new Set(['ar', 'fa', 'ur', 'he', 'yi', 'ps', 'sd', 'ug', 'dv', 'ckb'])
/** how much of a document's text detection reads: enough to tell, quick on a long book */
const SAMPLE = 10_000

/**
 * The language an HTML export declares (`<html lang dir>`, docs/spec/editors.md, HTML export
 * language): the one the document's text is written in (`detectLanguage` on its first
 * 10,000 characters), else `fallback`, the interface language (a BCP 47 tag). A fallback that
 * narrows the detected language ("zh-TW" for Chinese text) is kept. `dir` is "rtl" for a
 * right-to-left language.
 * @param {string} text
 * @param {string} fallback
 * @returns {{ lang: string, dir: 'ltr' | 'rtl' }}
 */
export function documentLanguage(text, fallback) {
  const base = (tag) => tag.toLowerCase().split('-')[0]
  const found = detectLanguage(text.slice(0, SAMPLE))
  const lang = found === 'und' || base(fallback) === found ? fallback : found
  return { lang, dir: RTL_LANGS.has(base(lang)) ? 'rtl' : 'ltr' }
}
