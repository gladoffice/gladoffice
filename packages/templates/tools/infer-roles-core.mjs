// SPDX-License-Identifier: MIT
/**
 * Proposes roles for a template's elements and pages from their geometry, text and
 * category (docs/spec/template-semantics.md, Roles), and writes them into the template's
 * JSON text without reformatting it. Used by tools/infer-roles.mjs and the tests.
 * Deterministic: the same template always gets the same roles. A role an author set is
 * kept as it is.
 */

// ───────────────────────── text patterns (every script the templates use)

const BULLET_RE =
  /^\s*(?:[•·‣◦▪▫●○◆◇■□☐☑✓✔✗✘→►▸▹➜➔➤–—*-]|\(?(?:\d{1,2}|[a-zA-Z]|[ivx]{1,4})[.)、]|[①-⑳]|[一二三四五六七八九十]+[、.]|\d{1,2}\s*[—–-]\s)\s*/u
const QUOTE_OPEN_RE = /^\s*["“”„«‹「『‘'″〝]/u
const QUOTE_CLOSE_RE = /["“”»›」』’'″〞]\s*$/u
const ATTRIBUTION_RE = /^\s*[—–―~-]\s*\S/u
const EMAIL_RE = /[\w.+-]+@[\w-]+\.[\w.-]+/u
const URL_RE =
  /(?:https?:\/\/|www\.)\S+|(?<![\p{L}@])[\p{L}\d-]+\.(?:com|org|net|io|co|app|dev|studio|design|shop|art|me|fr|de|cn|jp|kr|uk|in|id|vn|th|br|mx|es|it|nl|au|ca)(?:\/\S*)?(?!\p{L})/iu
const PHONE_RE = /(?:\+\d[\d\s().-]{7,}\d|\(?\d{2,4}\)?[\s.-]\d{3,4}[\s.-]\d{3,4})/u
const HANDLE_RE = /(?:^|\s)@[\w.]{2,}/u
const CURRENCY_RE =
  /[$€£¥₹₩₫฿₱₦₺₽]|(?<!\p{L})(?:usd|eur|gbp|rmb|cny|jpy|krw|inr|idr|rp|vnd|thb|aed|sar|chf|mxn|brl|r\$)(?!\p{L})|元|円|원|đ(?!\p{L})/iu
const NUMBERISH_RE = /[\d٠-٩०-९%‰$€£¥₹₩₫฿+×x.,:/~<>≈−-]/u
const DIGIT_RE = /\p{Nd}/u

const MONTHS = [
  // en, fr, es, pt, de, it, nl, id/ms, tr, pl, sv, ru, uk, ar, he, hi, th, vi
  'jan(?:uary)?',
  'feb(?:ruary)?',
  'mar(?:ch)?',
  'apr(?:il)?',
  'may',
  'jun(?:e)?',
  'jul(?:y)?',
  'aug(?:ust)?',
  'sep(?:t(?:ember)?)?',
  'oct(?:ober)?',
  'nov(?:ember)?',
  'dec(?:ember)?',
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'setiembre',
  'octubre',
  'noviembre',
  'diciembre',
  'janeiro',
  'fevereiro',
  'março',
  'maio',
  'junho',
  'julho',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
  'januar',
  'februar',
  'märz',
  'juni',
  'juli',
  'oktober',
  'dezember',
  'gennaio',
  'febbraio',
  'aprile',
  'maggio',
  'giugno',
  'luglio',
  'settembre',
  'ottobre',
  'dicembre',
  'januari',
  'februari',
  'maart',
  'augustus',
  'maret',
  'mei',
  'agustus',
  'desember',
  'ocak',
  'şubat',
  'nisan',
  'mayıs',
  'haziran',
  'temmuz',
  'ağustos',
  'eylül',
  'ekim',
  'kasım',
  'aralık',
  'stycznia',
  'lutego',
  'marca',
  'kwietnia',
  'maja',
  'czerwca',
  'lipca',
  'sierpnia',
  'września',
  'października',
  'listopada',
  'grudnia',
  'январ[ья]',
  'феврал[ья]',
  'марта?',
  'апрел[ья]',
  'ма[йя]',
  'июн[ья]',
  'июл[ья]',
  'августа?',
  'сентябр[ья]',
  'октябр[ья]',
  'ноябр[ья]',
  'декабр[ья]',
  'січня',
  'лютого',
  'березня',
  'квітня',
  'травня',
  'червня',
  'липня',
  'серпня',
  'вересня',
  'жовтня',
  'листопада',
  'грудня',
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'إبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
  'كانون',
  'شباط',
  'آذار',
  'نيسان',
  'أيار',
  'حزيران',
  'تموز',
  'آب',
  'أيلول',
  'تشرين',
  'רמדאן',
  'ינואר',
  'פברואר',
  'מרץ',
  'אפריל',
  'מאי',
  'יוני',
  'יולי',
  'אוגוסט',
  'ספטמבר',
  'אוקטובר',
  'נובמבר',
  'דצמבר',
  'जनवरी',
  'फ़रवरी',
  'फरवरी',
  'मार्च',
  'अप्रैल',
  'मई',
  'जून',
  'जुलाई',
  'अगस्त',
  'सितंबर',
  'सितम्बर',
  'अक्टूबर',
  'नवंबर',
  'नवम्बर',
  'दिसंबर',
  'दिसम्बर',
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
  'ม\\.ค\\.',
  'ก\\.พ\\.',
  'มี\\.ค\\.',
  'เม\\.ย\\.',
  'พ\\.ค\\.',
  'มิ\\.ย\\.',
  'ก\\.ค\\.',
  'ส\\.ค\\.',
  'ก\\.ย\\.',
  'ต\\.ค\\.',
  'พ\\.ย\\.',
  'ธ\\.ค\\.',
  'tháng\\s*\\d{1,2}',
]
const WEEKDAYS = [
  '(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?',
  'lundi',
  'mardi',
  'mercredi',
  'jeudi',
  'vendredi',
  'samedi',
  'dimanche',
  'lunes',
  'martes',
  'miércoles',
  'jueves',
  'viernes',
  'sábado',
  'domingo',
  'segunda',
  'terça',
  'quarta',
  'quinta',
  'sexta',
  'montag',
  'dienstag',
  'mittwoch',
  'donnerstag',
  'freitag',
  'samstag',
  'sonntag',
  'senin',
  'selasa',
  'rabu',
  'kamis',
  'jumat',
  'sabtu',
  'minggu',
  'thứ\\s*(?:hai|ba|tư|năm|sáu|bảy)',
  'chủ\\s*nhật',
  'วัน(?:จันทร์|อังคาร|พุธ|พฤหัสบดี|ศุกร์|เสาร์|อาทิตย์)',
  'الاثنين',
  'الثلاثاء',
  'الأربعاء',
  'الخميس',
  'الجمعة',
  'السبت',
  'الأحد',
  'सोमवार',
  'मंगलवार',
  'बुधवार',
  'गुरुवार',
  'शुक्रवार',
  'शनिवार',
  'रविवार',
]
const NOT_LETTER_BEFORE = '(?<![\\p{L}\\p{M}])'
const NOT_LETTER_AFTER = '(?![\\p{L}\\p{M}])'
const MONTH_RE = new RegExp(
  `${NOT_LETTER_BEFORE}(?:${MONTHS.join('|')})\\.?${NOT_LETTER_AFTER}`,
  'iu',
)
const WEEKDAY_RE = new RegExp(
  `${NOT_LETTER_BEFORE}(?:${WEEKDAYS.join('|')})\\.?${NOT_LETTER_AFTER}`,
  'iu',
)
const CJK_DATE_RE =
  /\d{1,4}\s*[年月]\s*\d{0,2}\s*[月日号號]?|\d{1,2}\s*월\s*\d{1,2}\s*일|\d{4}\s*년|[월화수목금토일]요일|星期[一二三四五六日天]|(?<!\p{L})周[一二三四五六日]|[月火水木金土日]曜|[〇一二三四五六七八九十]+月[〇一二三四五六七八九十]+日/u
const NUMERIC_DATE_RE =
  /(?<!\d)(?:\d{1,2}[./-]\d{1,2}[./-](?:19|20)?\d{2}|(?:19|20)\d{2}[./-]\d{1,2}(?:[./-]\d{1,2})?)(?!\d)|[٠-٩]{1,2}\/[٠-٩]{1,2}/u
const YEAR_ONLY_RE = /^\s*(?:19|20)\d{2}(?:\s*[–—/-]\s*(?:19|20)?\d{2,4})?\s*$/u
const TIME_RE =
  /(?<![\d.])(?:[01]?\d|2[0-3])\s*[:h]\s*[0-5]\d(?![\d.])|(?<![\d.])\d{1,2}\.[0-5]\d\s*(?:am|pm|uhr|h)(?!\p{L})|(?<!\d)\d{1,2}\s*(?:am|pm|a\.m\.|p\.m\.)(?!\p{L})|\d{1,2}\s*(?:点|時|时|시)(?:\s*\d{1,2}\s*(?:分|분))?|(?:上午|下午|晚上|午前|午後|오전|오후)\s*\d|[٠-٩]{1,2}:[٠-٩]{2}|(?<!\p{L})(?:noon|midnight|midi|minuit)(?!\p{L})/iu
const LOCATION_RE = new RegExp(
  `${NOT_LETTER_BEFORE}(?:street|st\\.|avenue|ave\\.?|road|rd\\.|lane|boulevard|blvd|plaza|square|hall|hotel|ballroom|garden|gardens|lodge|chapel|church|auditorium|dock|venue|campus|park|museum|gallery|theatre|theater|centre|center|arena|stadium|pavilion|rue|place|quai|calle|avenida|plaza|paseo|rua|praça|straße|strasse|platz|weg|via|piazza|jalan|jl\\.|gedung|đường|phố|quận|ถนน|ซอย|شارع|ميدان|रोड|मार्ग|ул\\.|улица|проспект)${NOT_LETTER_AFTER}|[路街巷號号]\\s*\\d|\\d\\s*[號号]|广场|廣場|会馆|會館|美术馆|美術館|博物馆|博物館|体育馆|公园|公園|会場|会场|ホール|센터|공원|광장|홀`,
  'iu',
)
const BIG_DECORATION_OPACITY = 0.3
/** roles set in small type: an id that says so is wrong about large words */
const SMALL_ROLES = new Set([
  'date',
  'time',
  'location',
  'contact',
  'price',
  'caption',
  'label',
  'footer',
  'page-number',
  'role-title',
  'nav',
  'cta',
  'stat-label',
  'attribution',
])

// ───────────────────────── id and name hints

/**
 * words in an element's id and name that say what it is
 * @type {[string[], string | null][]}
 */
const HINTS = [
  [['statusbar', 'battery', 'signal', 'wifi', 'notch', 'homebar'], null],
  [['pagenum', 'pageno', 'folio', 'slidenum', 'pagination'], 'page-number'],
  [['eyebrow', 'kicker', 'overline', 'pretitle', 'supertitle', 'preheader'], 'eyebrow'],
  [
    [
      'subtitle',
      'sub',
      'subhead',
      'subheading',
      'subline',
      'tagline',
      'strap',
      'strapline',
      'dek',
      'standfirst',
      'slogan',
      'motto',
    ],
    'subtitle',
  ],
  [['title', 'headline', 'hed', 'masthead'], 'title'],
  [['heading', 'h2', 'h3'], 'heading'],
  [['quote', 'pullquote', 'testimonial', 'review', 'blockquote', 'verse'], 'quote'],
  [['attribution', 'author', 'cite', 'citation', 'byline', 'reviewer'], 'attribution'],
  [['cta', 'button', 'btn', 'rsvp'], 'cta'],
  [['nav', 'navlink', 'navitem', 'menuitem', 'tab', 'tabs', 'tabbar', 'breadcrumb'], 'nav'],
  [
    [
      'brand',
      'logo',
      'wordmark',
      'company',
      'org',
      'organisation',
      'organization',
      'monogram',
      'publisher',
      'studio',
    ],
    'brand',
  ],
  [
    [
      'contact',
      'phone',
      'tel',
      'email',
      'mail',
      'web',
      'website',
      'url',
      'handle',
      'social',
      'instagram',
      'address',
      'addr',
      'site',
    ],
    'contact',
  ],
  [
    [
      'footer',
      'foot',
      'legal',
      'copyright',
      'fineprint',
      'disclaimer',
      'colophon',
      'footnote',
      'source',
      'sources',
    ],
    'footer',
  ],
  [['price', 'cost', 'fee', 'fare', 'prices'], 'price'],
  [
    [
      'name',
      'recipient',
      'guest',
      'person',
      'speaker',
      'honoree',
      'signer',
      'presenter',
      'candidate',
      'fullname',
      'couple',
      'bride',
      'groom',
    ],
    'name',
  ],
  [['role', 'job', 'jobtitle', 'position', 'occupation', 'profession'], 'role-title'],
  [['date', 'dates', 'when', 'day', 'weekday', 'dow', 'year', 'month', 'deadline'], 'date'],
  [['time', 'hours', 'clock', 'doors'], 'time'],
  [['venue', 'place', 'location', 'where', 'city', 'loc'], 'location'],
  [
    [
      'stat',
      'stats',
      'num',
      'number',
      'figure',
      'kpi',
      'metric',
      'percent',
      'pct',
      'count',
      'bignum',
      'bignumber',
      'value',
    ],
    'stat',
  ],
  [['caption', 'cap', 'credit', 'credits', 'legend'], 'caption'],
  [
    ['label', 'tag', 'chip', 'badge', 'pill', 'unit', 'meta', 'category', 'chapter', 'status'],
    'label',
  ],
  [['list', 'bullets', 'bullet', 'points', 'items', 'checklist', 'steps', 'agenda'], 'list'],
  [
    [
      'body',
      'copy',
      'para',
      'paragraph',
      'desc',
      'description',
      'intro',
      'lede',
      'lead',
      'blurb',
      'summary',
      'detail',
      'details',
      'note',
      'notes',
      'info',
      'message',
      'msg',
      'story',
      'bio',
      'about',
    ],
    'body',
  ],
]
const HINT_OF = new Map()
for (const [words, role] of HINTS) for (const w of words) HINT_OF.set(w, role)
/** words that name a phone's status bar or home indicator only on an app screen's edge */
const BAR_WORDS = new Set(['status', 'indicator'])

function tokens(el) {
  return `${el.id ?? ''} ${el.name ?? ''}`
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean)
}

/**
 * the role an element's id or name suggests: undefined when none, null for chrome.
 * `onBar`: the element sits on an app screen's top or bottom edge (status bar, home indicator).
 */
function hintOf(el, onBar = false) {
  const toks = tokens(el)
  let best
  let bestRank = Infinity
  for (const [i, tok] of toks.entries()) {
    if (onBar && BAR_WORDS.has(tok)) return null
    if (tok === 'status' && toks[i + 1] === 'bar') return null
    if (!HINT_OF.has(tok)) continue
    const role = HINT_OF.get(tok)
    if (role === null) return null
    const rank = HINTS.findIndex(([words]) => words.includes(tok))
    // the last word of an id names the thing ("date-label" is a label); earlier ones its owner
    const r = rank - (tok === toks[toks.length - 1] ? 100 : 0)
    if (r < bestRank) {
      best = role
      bestRank = r
    }
  }
  return best
}

// ───────────────────────── geometry and text measures

/**
 * @typedef {{ text: string, paras: string[], size: number, bold: boolean, chars: number, lines: number,
 *   digits: number, numberish: number, letters: number, upper: boolean, prominence: number }} TextInfo
 * @typedef {{ el: Record<string, any>, path: number[], parent: FlatNode | null, x: number, y: number,
 *   w: number, h: number, order: number, info: TextInfo, hint?: string | null, skip?: boolean,
 *   strongHint?: boolean }} FlatNode a text's `info`, `hint`, `skip` and `strongHint` are set once
 *   it is read
 */

/**
 * every element with its page-space box, in drawing order
 * @param {number[]} [path]
 * @param {FlatNode | null} [parent]
 * @param {FlatNode[]} [out]
 * @returns {FlatNode[]}
 */
function flatten(elements, ox = 0, oy = 0, path = [], parent = null, out = []) {
  elements.forEach((el, i) => {
    const node = /** @type {FlatNode} */ ({
      el,
      path: [...path, i],
      parent,
      x: ox + el.x,
      y: oy + el.y,
      w: el.width,
      h: el.height,
      order: out.length,
    })
    out.push(node)
    if (el.type === 'group') flatten(el.children ?? [], node.x, node.y, node.path, node, out)
  })
  return out
}

/** a script-weighted width estimate (the validator's) in px for one line */
function lineWidth(line, size, spacing = 0) {
  let w = 0
  for (const ch of line) {
    if (/[぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]/.test(ch)) w += 1.0
    else if (/[؀-ۿ]/.test(ch)) w += 0.5
    else w += 0.55
  }
  return w * size * (1 + (spacing || 0))
}

function textInfo(node) {
  const el = node.el
  const text = String(el.text ?? '').trim()
  const paras = text.split('\n').filter((p) => p.trim())
  const size = (el.fontSize ?? 16) * (el.fontScale ?? 1)
  const visible = [...text.replace(/\s+/g, '')]
  const lines = paras.reduce(
    (n, p) =>
      n + Math.max(1, Math.ceil(lineWidth(p, size, el.letterSpacing) / Math.max(1, el.width))),
    0,
  )
  const digits = visible.filter((c) => DIGIT_RE.test(c)).length
  const numberish = visible.filter((c) => NUMBERISH_RE.test(c)).length
  const letters = visible.filter((c) => /\p{L}/u.test(c)).length
  return {
    text,
    paras,
    size,
    bold: (el.fontWeight ?? 400) >= 600,
    chars: visible.length,
    lines,
    digits,
    numberish,
    letters,
    upper: letters > 1 && (el.textTransform === 'uppercase' || text === text.toUpperCase()),
    prominence: size * ((el.fontWeight ?? 400) >= 600 ? 1.12 : 1),
  }
}

const cx = (n) => n.x + n.w / 2
const cy = (n) => n.y + n.h / 2
const overlapX = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x))
const overlapY = (a, b) => Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
const contains = (outer, inner, slack = 2) =>
  inner.x >= outer.x - slack &&
  inner.y >= outer.y - slack &&
  inner.x + inner.w <= outer.x + outer.w + slack &&
  inner.y + inner.h <= outer.y + outer.h + slack
/** a text box's visible height: auto-height boxes grow to their lines */
const textBottom = (n) =>
  n.y +
  Math.max(
    n.el.autoHeight === false ? n.h : 0,
    n.info.lines * n.info.size * (n.el.lineHeight ?? 1.2),
  )
const median = (xs) => {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]
}

/** texts set alike and lined up with `n`: the other cells of its row or column */
function peersOf(n, texts) {
  return texts.filter(
    (m) =>
      m !== n &&
      Math.abs(m.info.size - n.info.size) < 0.5 &&
      (m.el.fontWeight ?? 400) === (n.el.fontWeight ?? 400) &&
      m.el.fontFamily === n.el.fontFamily &&
      (Math.abs(m.x - n.x) <= 6 || Math.abs(m.y - n.y) <= 6),
  )
}

/** a cell of a row, or of a column of three or more */
function inRowOrColumn(n, texts) {
  const peers = peersOf(n, texts)
  return peers.some((m) => Math.abs(m.y - n.y) <= 6) || peers.length >= 2
}

/** "1", "2", "3" on one page: numbers of items, not figures */
function inSeries(n, texts) {
  const value = (m) => (/^\s*\d{1,2}\s*$/u.test(m.info.text) ? Number(m.info.text) : NaN)
  const v = value(n)
  if (Number.isNaN(v)) return false
  return texts.some(
    (m) => m !== n && Math.abs(m.info.size - n.info.size) < 0.5 && Math.abs(value(m) - v) === 1,
  )
}

function isStatText(info) {
  if (!info.digits || info.chars > 12 || info.paras.length > 1) return false
  if (YEAR_ONLY_RE.test(info.text)) return false
  // "01", "3.": an item's number, not a figure
  if (/^\s*(?:0\d|\d{1,2}\s*[.)])\s*$/u.test(info.text)) return false
  if (info.numberish / info.chars >= 0.5) return true
  // a figure and its unit ("6 weeks", "3 kg"), not a number starting a phrase
  const words = info.text
    .replace(/[\d٠-٩०-९.,:+×x%$€£¥₹₩₫฿~<>≈−-]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  return words.length <= 1 && [...(words[0] ?? '')].length <= 6
}

function isDateText(info) {
  if (info.chars > 60 || info.paras.length > 2) return false
  if (YEAR_ONLY_RE.test(info.text)) return true
  if (CJK_DATE_RE.test(info.text) || NUMERIC_DATE_RE.test(info.text)) return true
  return (
    (MONTH_RE.test(info.text) || WEEKDAY_RE.test(info.text)) &&
    (info.digits > 0 || info.chars <= 12)
  )
}

const isTimeText = (info) => info.chars <= 40 && info.paras.length <= 2 && TIME_RE.test(info.text)

function isContactText(info) {
  if (info.paras.length > 6) return false
  const t = info.text
  return EMAIL_RE.test(t) || URL_RE.test(t) || PHONE_RE.test(t) || HANDLE_RE.test(t)
}

function isListText(el, info, readingSize) {
  if (el.listStyle === 'bullet' || el.listStyle === 'number') return true
  if (info.paras.length < 2) return false
  const bulleted = info.paras.filter((p) => BULLET_RE.test(p)).length
  if (bulleted >= 2 && bulleted >= info.paras.length * 0.6) return true
  // Independent short lines with spare width, not manual wrapping or display type.
  return (
    info.paras.length >= 3 &&
    info.size <= readingSize * 1.2 &&
    info.paras.every((p) => {
      const line = p.trim()
      const part = { ...info, text: line, paras: [line], chars: [...line].length }
      return (
        [...line].length <= 48 &&
        line.split(/\s+/u).length <= 8 &&
        !/^\p{Ll}|[.!?。！？,;:]$/u.test(line) &&
        !/^(?:a|an|the|and|or|of|to|for|with|in|on|at|by|from|as|this|that|which)\b/iu.test(line) &&
        !isDateText(part) &&
        !isTimeText(part) &&
        !LOCATION_RE.test(line) &&
        lineWidth(line, info.size, el.letterSpacing) <= el.width * 0.8
      )
    })
  )
}

function isQuoteText(info) {
  return (
    info.chars >= 12 &&
    QUOTE_OPEN_RE.test(info.text) &&
    (QUOTE_CLOSE_RE.test(info.text) || info.chars > 30)
  )
}

const PORTRAIT_WORDS = new Set([
  'portrait',
  'headshot',
  'avatar',
  'face',
  'person',
  'people',
  'member',
  'speaker',
  'profile',
  'host',
  'chef',
  'founder',
  'team',
])
const DECOR_IMAGE_WORDS = new Set([
  'pattern',
  'texture',
  'border',
  'tile',
  'grain',
  'noise',
  'paper',
  'lattice',
  'ornament',
  'divider',
  'flourish',
  'corner',
  'tape',
  'strip',
  'signature',
  'stamp',
  'seal',
  'watermark',
  'frieze',
  'motif',
  'swirl',
  'deco',
  'decor',
  'squiggle',
  'doodle',
  'sticker',
  'band',
])
const LOGO_WORDS = new Set([
  'logo',
  'mark',
  'emblem',
  'crest',
  'wordmark',
  'brandmark',
  'monogram',
  'badge',
])
const ICON_WORDS = new Set(['icon', 'glyph', 'pictogram', 'pin', 'arrow', 'star', 'check'])

function imageWords(el) {
  return new Set(
    `${el.id ?? ''} ${el.name ?? ''} ${String(el.src ?? '')
      .replace(/^asset:/, '')
      .replace(/\.\w+$/, '')}`
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .split(/[^a-z]+/),
  )
}

// ───────────────────────── lexicons for page roles

const lex = (words) => new RegExp(`(?:^|[^\\p{L}])(?:${words.join('|')})(?:$|[^\\p{L}])`, 'iu')
const lexCjk = (words) => new RegExp(words.join('|'), 'u')
const anyOf =
  (...res) =>
  (s) =>
    res.some((re) => re.test(s))

/** @type {[string, (s: string) => boolean][]} */
const DECK_NAME_ROLES = [
  [
    'title',
    anyOf(
      lex([
        'cover',
        'title',
        'title slide',
        'couverture',
        'portada',
        'capa',
        'sampul',
        'titel',
        'copertina',
        'kapak',
        'обложка',
        'غلاف',
        'כריכה',
        'आवरण',
        'bìa',
        'trang bìa',
      ]),
      lexCjk(['封面', '表紙', '표지', 'ปก']),
    ),
  ],
  [
    'closing',
    anyOf(
      lex([
        'closing',
        'close',
        'ask',
        'the ask',
        'thanks',
        'thank you',
        'end',
        'cta',
        'call to action',
        'conclusion',
        'merci',
        'clôture',
        'gracias',
        'cierre',
        'obrigado',
        'encerramento',
        'danke',
        'abschluss',
        'terima kasih',
        'penutup',
        'cảm ơn',
        'kết thúc',
        'kapanış',
        'teşekkürler',
      ]),
      lexCjk([
        '结束',
        '结语',
        '谢谢',
        '致谢',
        '感谢',
        '結語',
        '終わり',
        'ありがとう',
        '마무리',
        '감사',
        'ขอบคุณ',
        'ปิดท้าย',
        'شكرا',
        'ختام',
        'धन्यवाद',
        'समापन',
        'תודה',
        'спасибо',
      ]),
    ),
  ],
  [
    'agenda',
    anyOf(
      lex([
        'agenda',
        'contents',
        'table of contents',
        'overview',
        'outline',
        'promise',
        'sommaire',
        'índice',
        'indice',
        'temario',
        'pauta',
        'inhalt',
        'tagesordnung',
        'daftar isi',
        'mục lục',
        'nội dung',
        'içindekiler',
        'gündem',
      ]),
      lexCjk([
        '目录',
        '目錄',
        '议程',
        '議程',
        '目次',
        'アジェンダ',
        '목차',
        '안건',
        'สารบัญ',
        'วาระ',
        'جدول',
        'المحتويات',
        'विषय सूची',
        'एजेंडा',
        'סדר יום',
        'содержание',
        'повестка',
      ]),
    ),
  ],
  [
    'team',
    anyOf(
      lex([
        'team',
        'people',
        'our team',
        'who we are',
        'speakers',
        'équipe',
        'equipo',
        'equipe',
        'tim',
        'đội ngũ',
        'ekip',
      ]),
      lexCjk(['团队', '團隊', 'チーム', '팀', 'ทีม', 'فريق', 'टीम', 'צוות', 'команда']),
    ),
  ],
  [
    'quote',
    anyOf(
      lex([
        'quote',
        'voice',
        'voices',
        'testimonial',
        'citation',
        'cita',
        'citação',
        'zitat',
        'kutipan',
        'trích dẫn',
        'alıntı',
      ]),
      lexCjk([
        '引言',
        '引语',
        '语录',
        '引用',
        '인용',
        'คำคม',
        'اقتباس',
        'उद्धरण',
        'ציטוט',
        'цитата',
      ]),
    ),
  ],
  [
    'section',
    anyOf(
      lex([
        'section',
        'section opener',
        'opener',
        'chapter',
        'divider',
        'part',
        'partie',
        'chapitre',
        'sección',
        'capítulo',
        'seção',
        'kapitel',
        'abschnitt',
        'bagian',
        'bab',
        'phần',
        'chương',
        'bölüm',
      ]),
      lexCjk([
        '章节',
        '篇章',
        '章節',
        '第.部分',
        'セクション',
        '섹션',
        'ส่วน',
        'بخش',
        'قسم',
        'अध्याय',
        'פרק',
        'раздел',
      ]),
    ),
  ],
  [
    'timeline',
    anyOf(
      lex([
        'timeline',
        'process',
        'roadmap',
        'milestones',
        'schedule',
        'history',
        'journey',
        'steps',
        'chronologie',
        'calendrier',
        'feuille de route',
        'étapes',
        'cronología',
        'cronograma',
        'hoja de ruta',
        'etapas',
        'zeitplan',
        'meilensteine',
        'linimasa',
        'jadwal',
        'lộ trình',
        'lịch trình',
        'zaman çizelgesi',
      ]),
      lexCjk([
        '时间线',
        '時間線',
        '路线图',
        '路線圖',
        '里程碑',
        '流程',
        '历程',
        '歷程',
        '日程',
        'ロードマップ',
        'スケジュール',
        '타임라인',
        '로드맵',
        '일정',
        'ไทม์ไลน์',
        'กำหนดการ',
        'الجدول الزمني',
        'खाका',
        'समयरेखा',
        'ציר זמן',
        'дорожная карта',
      ]),
    ),
  ],
  [
    'stats',
    anyOf(
      lex([
        'big number',
        'numbers',
        'stats',
        'statistics',
        'metrics',
        'kpi',
        'kpis',
        'key figures',
        'results',
        'by the numbers',
        'data',
        'data story',
        'chiffres',
        'chiffres clés',
        'cifras',
        'números',
        'kennzahlen',
        'zahlen',
        'angka',
        'số liệu',
        'rakamlar',
      ]),
      lexCjk([
        '数据',
        '數據',
        '数字',
        '數字',
        '指标',
        '指標',
        '成绩',
        '業績',
        '数値',
        '실적',
        '수치',
        'ตัวเลข',
        'الأرقام',
        'आंकड़े',
        'מספרים',
        'цифры',
      ]),
    ),
  ],
  [
    'comparison',
    anyOf(
      lex([
        'comparison',
        'compare',
        'versus',
        'vs',
        'before and after',
        'before after',
        'options',
        'comparaison',
        'avant après',
        'comparación',
        'comparação',
        'vergleich',
        'perbandingan',
        'so sánh',
        'karşılaştırma',
      ]),
      lexCjk([
        '对比',
        '對比',
        '比较',
        '比較',
        '비교',
        'เปรียบเทียบ',
        'مقارنة',
        'तुलना',
        'השוואה',
        'сравнение',
      ]),
    ),
  ],
  [
    'picture',
    anyOf(
      lex([
        'image',
        'photo',
        'picture',
        'one image',
        'gallery',
        'visual',
        'showcase',
        'galerie',
        'galería',
        'galeria',
        'foto',
        'bild',
        'gambar',
        'hình ảnh',
        'görsel',
      ]),
      lexCjk([
        '图片',
        '圖片',
        '照片',
        '画廊',
        '写真',
        'ギャラリー',
        '사진',
        '갤러리',
        'ภาพ',
        'صورة',
        'तस्वीर',
        'תמונה',
        'фото',
      ]),
    ),
  ],
  ['two-content', anyOf(lex(['two columns', 'two column', 'two content', 'side by side']))],
]

const SITE_NAME_ROLES = [
  [
    'home',
    anyOf(
      lex([
        'home',
        'index',
        'landing',
        'start',
        'accueil',
        'inicio',
        'início',
        'startseite',
        'beranda',
        'trang chủ',
        'ana sayfa',
        'главная',
      ]),
      lexCjk([
        '首页',
        '首頁',
        '主页',
        'ホーム',
        'トップ',
        '홈',
        '메인',
        'หน้าแรก',
        'الرئيسية',
        'होम',
        'मुख्य',
        'דף הבית',
      ]),
    ),
  ],
  [
    'about',
    anyOf(
      lex([
        'about',
        'about us',
        'our story',
        'story',
        'who we are',
        'team',
        'people',
        'mission',
        'history',
        'à propos',
        'qui sommes nous',
        'nosotros',
        'sobre',
        'quiénes somos',
        'über uns',
        'tentang',
        'giới thiệu',
        'hakkımızda',
        'о нас',
      ]),
      lexCjk([
        '关于',
        '關於',
        '我们',
        '故事',
        '会社概要',
        '私たち',
        '소개',
        '스토리',
        'เกี่ยวกับ',
        'من نحن',
        'हमारे बारे',
        'אודות',
      ]),
    ),
  ],
  [
    'services',
    anyOf(
      lex([
        'services',
        'service',
        'what we do',
        'offer',
        'offering',
        'offerings',
        'solutions',
        'programs',
        'programmes',
        'classes',
        'courses',
        'treatments',
        'features',
        'product',
        'products',
        'menu',
        'rooms',
        'stays',
        'visit',
        'prepare',
        'services',
        'prestations',
        'servicios',
        'serviços',
        'leistungen',
        'layanan',
        'dịch vụ',
        'hizmetler',
        'услуги',
      ]),
      lexCjk([
        '服务',
        '服務',
        '产品',
        '課程',
        '课程',
        'サービス',
        'メニュー',
        '서비스',
        '메뉴',
        'บริการ',
        'خدمات',
        'सेवाएं',
        'שירותים',
      ]),
    ),
  ],
  [
    'work',
    anyOf(
      lex([
        'work',
        'works',
        'portfolio',
        'projects',
        'project',
        'case studies',
        'case study',
        'studies',
        'gallery',
        'collection',
        'shop',
        'store',
        'exhibitions',
        'réalisations',
        'projets',
        'proyectos',
        'trabajos',
        'projetos',
        'arbeiten',
        'projekte',
        'karya',
        'proyek',
        'dự án',
        'projeler',
      ]),
      lexCjk([
        '作品',
        '案例',
        '项目',
        '項目',
        '実績',
        'ギャラリー',
        '작품',
        '포트폴리오',
        'ผลงาน',
        'أعمال',
        'परियोजनाएं',
        'עבודות',
      ]),
    ),
  ],
  [
    'pricing',
    anyOf(
      lex([
        'pricing',
        'prices',
        'price',
        'plans',
        'plan',
        'rates',
        'tickets',
        'membership',
        'tarifs',
        'prix',
        'precios',
        'planes',
        'preços',
        'preise',
        'harga',
        'bảng giá',
        'fiyatlar',
        'цены',
      ]),
      lexCjk([
        '价格',
        '價格',
        '定价',
        '套餐',
        '料金',
        'プラン',
        '가격',
        '요금',
        'ราคา',
        'الأسعار',
        'मूल्य',
        'מחירים',
      ]),
    ),
  ],
  [
    'contact',
    anyOf(
      lex([
        'contact',
        'contact us',
        'get in touch',
        'book',
        'booking',
        'reserve',
        'reservations',
        'enquire',
        'apply',
        'join',
        'find us',
        'location',
        'visit us',
        'kontakt',
        'contacto',
        'contato',
        'nous contacter',
        'kontak',
        'hubungi',
        'liên hệ',
        'iletişim',
        'контакты',
      ]),
      lexCjk([
        '联系',
        '聯繫',
        '聯絡',
        '预约',
        '預約',
        'お問い合わせ',
        'アクセス',
        '予約',
        '문의',
        '연락',
        '예약',
        'ติดต่อ',
        'اتصل',
        'संपर्क',
        'צור קשר',
      ]),
    ),
  ],
  [
    'blog',
    anyOf(
      lex([
        'blog',
        'journal',
        'news',
        'articles',
        'article',
        'stories',
        'notes',
        'insights',
        'updates',
        'press',
        'actualités',
        'noticias',
        'notícias',
        'neuigkeiten',
        'berita',
        'tin tức',
        'haberler',
        'новости',
      ]),
      lexCjk([
        '博客',
        '日志',
        '新闻',
        '新聞',
        '文章',
        'ブログ',
        'ニュース',
        '블로그',
        '뉴스',
        'บล็อก',
        'ข่าว',
        'مدونة',
        'ब्लॉग',
        'בלוג',
      ]),
    ),
  ],
]

const APP_NAME_ROLES = [
  [
    'onboarding',
    anyOf(
      lex([
        'onboarding',
        'welcome',
        'splash',
        'start',
        'get started',
        'intro',
        'sign in',
        'sign up',
        'login',
        'log in',
        'register',
        'bienvenue',
        'commencer',
        'bienvenido',
        'empezar',
        'começar',
        'bem vindo',
        'willkommen',
        'mulai',
        'selamat datang',
        'bắt đầu',
        'chào mừng',
        'başla',
        'hoş geldiniz',
      ]),
      lexCjk([
        '欢迎',
        '歡迎',
        '开始',
        '開始',
        'ようこそ',
        'はじめる',
        '시작',
        '환영',
        'เริ่ม',
        'ยินดีต้อนรับ',
        'مرحبا',
        'ابدأ',
        'शुरू',
        'स्वागत',
        'ברוכים',
      ]),
    ),
  ],
  [
    'settings',
    anyOf(
      lex([
        'settings',
        'preferences',
        'options',
        'réglages',
        'paramètres',
        'ajustes',
        'configuración',
        'configurações',
        'einstellungen',
        'pengaturan',
        'cài đặt',
        'ayarlar',
        'настройки',
      ]),
      lexCjk(['设置', '設置', '設定', '설정', 'ตั้งค่า', 'الإعدادات', 'सेटिंग', 'הגדרות']),
    ),
  ],
  [
    'profile',
    anyOf(
      lex([
        'profile',
        'account',
        'me',
        'my account',
        'profil',
        'perfil',
        'cuenta',
        'conta',
        'konto',
        'akun',
        'hồ sơ',
        'tài khoản',
        'hesap',
        'профиль',
      ]),
      lexCjk([
        '我的',
        '个人',
        '個人',
        'プロフィール',
        'マイページ',
        '프로필',
        '마이',
        'โปรไฟล์',
        'الملف',
        'प्रोफ़ाइल',
        'פרופיל',
      ]),
    ),
  ],
  [
    'form',
    anyOf(
      lex([
        'form',
        'new',
        'add',
        'create',
        'edit',
        'compose',
        'checkout',
        'cart',
        'book',
        'booking',
        'order',
        'reserve',
        'log',
        'entry',
        'request',
        'pay',
        'payment',
        'nouveau',
        'ajouter',
        'commande',
        'nuevo',
        'añadir',
        'pedido',
        'novo',
        'neu',
        'bestellen',
        'baru',
        'tambah',
        'pesan',
        'thêm',
        'đặt',
        'sipariş',
      ]),
      lexCjk([
        '新建',
        '添加',
        '编辑',
        '下单',
        '预订',
        '預訂',
        '結帳',
        '注文',
        '予約',
        '追加',
        '추가',
        '주문',
        '예약',
        'จอง',
        'สั่ง',
        'طلب',
        'ऑर्डर',
        'הזמנה',
      ]),
    ),
  ],
  [
    'list',
    anyOf(
      lex([
        'list',
        'lists',
        'search',
        'explore',
        'browse',
        'results',
        'saved',
        'favorites',
        'favourites',
        'history',
        'library',
        'inbox',
        'messages',
        'notes',
        'records',
        'activity',
        'goals',
        'tasks',
        'checks',
        'checklist',
        'prepare',
        'plan',
        'plans',
        'orders',
        'feed',
        'catalog',
        'menu',
        'notifications',
        'liste',
        'recherche',
        'notas',
        'lista',
        'buscar',
        'suche',
        'catatan',
        'daftar',
        'persiapan',
        'cari',
        'ghi chú',
        'danh sách',
        'chuẩn bị',
        'tìm kiếm',
        'notlar',
      ]),
      lexCjk([
        '列表',
        '清单',
        '清單',
        '搜索',
        '记录',
        '記錄',
        '笔记',
        '筆記',
        '準備',
        '准备',
        'リスト',
        '検索',
        '記録',
        'メモ',
        '목록',
        '검색',
        '기록',
        '준비',
        '노트',
        'รายการ',
        'ค้นหา',
        'บันทึก',
        'قائمة',
        'بحث',
        'सूची',
        'רשימה',
      ]),
    ),
  ],
  [
    'detail',
    anyOf(
      lex([
        'detail',
        'details',
        'item',
        'product',
        'article',
        'recipe',
        'route',
        'course',
        'player',
        'session',
        'appointment',
        'summary',
        'review',
        'track',
        'chat',
        'map',
        'breathe',
        'timer',
        'workout',
        'lesson',
        'détail',
        'detalle',
        'revisión',
        'resumen',
        'detalhe',
        'rincian',
        'chi tiết',
      ]),
      lexCjk([
        '详情',
        '詳情',
        '詳細',
        '路线',
        '路線',
        '课程',
        'コース',
        '상세',
        '코스',
        '크루',
        'รายละเอียด',
        'تفاصيل',
        'विवरण',
        'פרטים',
      ]),
    ),
  ],
  [
    'home',
    anyOf(
      lex([
        'home',
        'today',
        'dashboard',
        'overview',
        'discover',
        'main',
        'accueil',
        "aujourd'hui",
        'inicio',
        'hoy',
        'início',
        'hoje',
        'heute',
        'beranda',
        'hari ini',
        'trang chủ',
        'hôm nay',
        'bugün',
        'главная',
      ]),
      lexCjk([
        '首页',
        '首頁',
        '今天',
        '今日',
        'ホーム',
        '홈',
        '오늘',
        'หน้าแรก',
        'วันนี้',
        'الرئيسية',
        'اليوم',
        'होम',
        'आज',
        'בית',
      ]),
    ),
  ],
]

const CLOSING_TEXT = anyOf(
  lex([
    'thank you',
    'thanks',
    'questions',
    'q&a',
    'q & a',
    "let's talk",
    'get in touch',
    'contact us',
    'merci',
    'gracias',
    'obrigad[oa]',
    'danke',
    'grazie',
    'terima kasih',
    'cảm ơn',
    'teşekkürler',
    'спасибо',
  ]),
  lexCjk([
    '谢谢',
    '謝謝',
    '感谢',
    '感謝',
    'ありがとう',
    '감사합니다',
    'ขอบคุณ',
    'شكرا',
    'धन्यवाद',
    'תודה',
  ]),
)

function nameRole(name, table) {
  if (!name) return undefined
  for (const [role, test] of table) if (test(String(name))) return role
  return undefined
}

// ───────────────────────── the inference

const PERSON_CATEGORIES = new Set([
  'business-card',
  'resume',
  'certificate',
  'invitation',
  'letterhead',
])

/**
 * Propose roles for one page. Returns { role?, elements: Map(node → { role, section? }) }.
 * `ctx`: { t, pageIndex, pageCount, repeated: Map(text → count of pages), kind }
 */
function inferPage(t, page, ctx) {
  const W = t.width
  const H = page.height ?? t.height
  const area = W * H
  const nodes = flatten(page.elements ?? [])
  const roles = new Map()
  const set = (node, role, extra) => {
    // decoration (a `deco` kind) takes no role
    if (node.el.role !== undefined || node.el.deco !== undefined || roles.has(node)) return
    roles.set(node, { role, ...extra })
  }
  const roleOf = (node) => node.el.role ?? roles.get(node)?.role
  const isFree = (node) => roleOf(node) === undefined && !node.skip
  const category = t.category
  const kind = ctx.kind
  const screenH = kind === 'site' ? t.height : H

  const texts = []
  for (const node of nodes) {
    if (node.el.type !== 'text') continue
    // a write-in line: underscores only
    if (/^[_\s]*_[_\s]*$/.test(String(node.el.text ?? ''))) set(node, 'blank')
    node.info = textInfo(node)
    const i = node.info
    const hidden = node.el.hidden || (node.el.opacity ?? 1) < 0.15 || node.parent?.el.opacity < 0.15
    const offPage = cx(node) < 0 || cx(node) > W || cy(node) < 0 || cy(node) > H
    // a word that is not language: a symbol, a stray mark, a big pale letter
    const noWords = i.letters + i.digits === 0
    const watermark =
      (node.el.opacity ?? 1) < BIG_DECORATION_OPACITY && i.size > 0.08 * Math.min(W, screenH)
    if (hidden || offPage || noWords || watermark) node.skip = true
    else texts.push(node)
    const onBar = kind === 'app' && (node.y < 0.06 * H || node.y + node.h > 0.94 * H)
    node.hint = hintOf(node.el, onBar)
    if (node.hint === null) node.skip = true
    // a status badge ("Shipped", "Queued") says what it is as plainly as a date does
    node.strongHint = node.hint === 'label' && tokens(node.el).includes('status')
  }
  // a copy of a text under or over it (a shadow, an outline) is decoration
  for (const n of texts)
    if (
      !n.skip &&
      texts.some(
        (m) =>
          m !== n &&
          !m.skip &&
          m.order < n.order &&
          m.info.text === n.info.text &&
          // overlapping it: two like cells side by side (S S in a calendar) are not copies
          Math.abs(m.x - n.x) < Math.min(0.03 * W, 0.5 * Math.max(m.w, n.w)) &&
          Math.abs(m.y - n.y) < Math.min(0.03 * H, 0.5 * Math.max(m.h, n.h)),
      )
    )
      n.skip = true
  const live = texts.filter((n) => !n.skip)
  // the usual size of words on the page; big figures do not count
  const sizes = live.filter((n) => !isStatText(n.info)).map((n) => n.info.size)
  const medianSize = median(sizes) || 16
  // the size most of the reading text is set in
  const bodySize =
    median(live.filter((n) => n.info.chars >= 30).map((n) => n.info.size)) || medianSize

  // ── media and data
  const images = []
  for (const node of nodes) {
    const el = node.el
    if (el.type === 'chart') set(node, 'chart')
    else if (el.type === 'table') set(node, 'table')
    else if (el.type === 'media') set(node, el.kind === 'video' ? 'video' : 'picture')
    else if (el.type === 'image') {
      const words = imageWords(el)
      const frac = (node.w * node.h) / area
      const has = (set) => [...words].some((w) => set.has(w))
      const offPage = cx(node) < 0 || cx(node) > W || cy(node) < 0 || cy(node) > H
      if (el.hidden || offPage) continue
      if (el.generated?.kind === 'qr' || words.has('qr') || words.has('qrcode')) set(node, 'qr')
      else if (el.generated?.kind === 'icon' || (has(ICON_WORDS) && frac < 0.02)) set(node, 'icon')
      else if (has(LOGO_WORDS) && frac < 0.08) set(node, 'logo')
      else if (!el.src) set(node, 'picture')
      else if (has(DECOR_IMAGE_WORDS) || (el.opacity ?? 1) < 0.35) node.skip = true
      else if (frac >= 0.012) set(node, 'picture')
      else set(node, 'icon')
      if (roleOf(node) === 'picture') images.push(node)
    }
  }

  // ── texts: decisive signals first
  const freeTexts = () => live.filter(isFree)
  for (const n of live) {
    const el = n.el
    if (el.field === 'slide-number' || el.footer === 'number') set(n, 'page-number')
    else if (el.field === 'date' || el.footer === 'date') set(n, 'date')
    else if (el.footer === 'text') set(n, 'footer')
    else if (el.placeholder) {
      const map = {
        title: 'title',
        subtitle: 'subtitle',
        body: 'body',
        body2: 'body',
        heading: 'heading',
        heading2: 'heading',
      }
      set(n, map[el.placeholder])
    }
  }

  // ── chrome of an app screen: the status bar's clock
  if (kind === 'app')
    for (const n of texts)
      if (n.y < 0.06 * H && TIME_RE.test(n.info.text) && n.info.chars <= 8) set(n, 'time')

  // ── a calendar's grid: day numbers are dates, hours times, weekday initials labels
  if (category === 'calendar' || category === 'planner') {
    const cells = freeTexts().filter((n) => n.info.chars <= 3 && n.info.size <= medianSize * 1.3)
    if (cells.length >= 10)
      for (const n of cells) {
        // a day of the month (in any digits; a week number above 31 is a label)
        const t = n.info.text.trim()
        const day = /^\p{Nd}{1,2}$/u.test(t) && !(/^\d+$/.test(t) && (+t < 1 || +t > 31))
        set(n, day ? 'date' : TIME_RE.test(t) ? 'time' : 'label')
      }
  }

  // ── navigation: three or more short texts on one line at the top of a site screen,
  // or along the bottom of an app screen (its tab bar)
  if (kind === 'site' || kind === 'app' || category === 'email') {
    const bands = kind === 'app' ? [[0.86 * H, H]] : [[0, Math.min(140, 0.14 * screenH)]]
    for (const [top, bottom] of bands) {
      const row = freeTexts().filter(
        (n) =>
          n.y >= top && n.y + n.h <= bottom + 4 && n.info.chars <= 24 && n.info.paras.length === 1,
      )
      const byLine = new Map()
      for (const n of row) {
        const key = Math.round(cy(n) / 12)
        byLine.set(key, [...(byLine.get(key) ?? []), n])
      }
      for (const line of byLine.values()) {
        if (line.length < 3) continue
        line.sort((a, b) => a.x - b.x)
        // the name at the start of a site's bar is its brand
        const [first, second] = line
        if (
          kind !== 'app' &&
          first &&
          second &&
          (first.info.prominence > second.info.prominence * 1.15 ||
            first.el.fontFamily !== second.el.fontFamily ||
            second.x - (first.x + first.w) > 3 * (line[2].x - (second.x + second.w)))
        ) {
          set(first, 'brand')
          line.shift()
        }
        for (const n of line)
          set(n, isCtaShape(n, nodes, 1.6 * Math.max(bodySize, medianSize), W) ? 'cta' : 'nav')
      }
    }
    // a site's brand alone at the top left
    if (kind === 'site')
      for (const n of freeTexts())
        if (
          n.y + n.h < Math.min(140, 0.14 * screenH) &&
          n.x < W * 0.25 &&
          n.info.chars <= 30 &&
          n.info.paras.length === 1
        ) {
          set(n, 'brand')
          break
        }
  }

  // ── hints from the element's id or name
  const WEAK_HINTS = new Set(['body', 'label', 'list'])
  const applyHints = (weak) => {
    for (const n of live) {
      if (!isFree(n) || n.hint === undefined) continue
      const role = /** @type {string} */ (n.hint)
      const i = n.info
      if (role === 'title') continue // decided with the geometry below
      if ((WEAK_HINTS.has(role) && !n.strongHint) !== weak) continue
      if (SMALL_ROLES.has(role) && i.size > 1.6 * Math.max(bodySize, medianSize)) continue
      if (
        role === 'cta' &&
        !(i.chars <= 40 && i.paras.length === 1 && i.size <= 1.6 * Math.max(bodySize, medianSize))
      )
        continue
      if (role === 'time' && !TIME_RE.test(i.text)) continue
      if ((role === 'name' || role === 'role-title') && !(i.chars <= 40 && i.paras.length <= 2))
        continue
      if (role === 'stat' && !(isStatText(i) || (i.digits && i.chars <= 8))) continue
      if (role === 'date' && !(isDateText(i) || i.digits || i.chars <= 20)) continue
      if (role === 'body' && isListText(n.el, i, Math.min(bodySize, medianSize))) set(n, 'list')
      else if (role === 'name' && !PERSON_CATEGORIES.has(category) && !nearPortrait(n, images))
        continue
      else if (role === 'label' && i.chars > 60) set(n, 'body')
      else if (role === 'list' && i.paras.length < 2) continue
      else if (role === 'nav' && i.chars > 30) continue
      else if (role === 'brand' && i.chars > 40) continue
      // the largest words of a deck page are its title, whatever the id says
      else if (
        role === 'brand' &&
        kind === 'deck' &&
        i.prominence >= 0.95 * Math.max(...live.map((m) => m.info.prominence))
      )
        continue
      else if (role === 'price' && !i.digits) continue
      else set(n, role)
    }
  }
  applyHints(false)

  // ── running text: the same words at the same place on most pages of a deck
  if (ctx.pageCount >= 3)
    for (const n of freeTexts()) {
      const key = `${n.info.text}@${Math.round(n.x / 20)},${Math.round(n.y / 20)}`
      if ((ctx.repeated.get(key) ?? 0) < Math.max(3, ctx.pageCount * 0.5)) continue
      if (/^\s*[\d\s/|·.-]+$/u.test(n.info.text)) set(n, 'page-number')
      else if (n.y > H * 0.5) set(n, 'footer')
      else set(n, n.info.chars <= 40 ? 'brand' : 'footer')
    }

  // ── category conventions
  if (category === 'logo') {
    const sorted = freeTexts().sort((a, b) => b.info.prominence - a.info.prominence)
    if (sorted[0]) set(sorted[0], 'brand')
    for (const n of sorted.slice(1)) set(n, n.info.chars <= 60 ? 'subtitle' : 'body')
  }
  if (category === 'quote') {
    const main = freeTexts()
      .filter((n) => n.info.chars >= 15)
      .sort((a, b) => b.info.chars * b.info.size - a.info.chars * a.info.size)[0]
    if (main) {
      set(main, 'quote')
      const by = freeTexts()
        .filter((n) => n.y >= main.y && n.info.chars <= 60 && n.info.size < main.info.size)
        .sort((a, b) => a.y - textBottom(main) - (b.y - textBottom(main)))[0]
      if (by) set(by, 'attribution')
    }
  }
  if (PERSON_CATEGORIES.has(category) && category !== 'invitation' && category !== 'certificate') {
    // the largest words on a card or a résumé are a person's name, the next their job
    const sorted = freeTexts()
      .filter(
        (n) =>
          n.info.paras.length <= 2 && n.info.chars <= 40 && n.info.chars >= 3 && !n.info.digits,
      )
      .sort((a, b) => b.info.prominence - a.info.prominence || a.y - b.y)
    const name = live.find((n) => roleOf(n) === 'name') ?? sorted[0]
    if (name) {
      set(name, category === 'letterhead' ? 'brand' : 'name')
      const job = sorted.find(
        (n) =>
          n !== name &&
          n.y >= name.y &&
          n.y - textBottom(name) < 3 * name.info.size &&
          overlapX(n, name) > 0 &&
          n.info.size < name.info.size,
      )
      if (job && category !== 'letterhead' && !live.some((n) => roleOf(n) === 'role-title'))
        set(job, 'role-title')
    }
  }

  // ── contact details, figures, page numbers, quotes, buttons, dates and times
  for (const n of freeTexts()) {
    const i = n.info
    if (isContactText(i) && !(i.chars > 200)) set(n, 'contact')
  }
  for (const n of freeTexts()) {
    const i = n.info
    if (
      /^\s*(?:\d{1,3}|\d{1,3}\s*(?:\/|\||of|de|von|sur)\s*\d{1,3}|p\.?\s*\d{1,3})\s*$/iu.test(
        i.text,
      ) &&
      i.size <= medianSize * 1.1 &&
      (n.y > 0.85 * H || n.y + n.h < 0.15 * H || n.x > 0.88 * W || n.x + n.w < 0.12 * W) &&
      ctx.pageCount > 1
    )
      set(n, 'page-number')
  }
  for (const n of freeTexts()) {
    const i = n.info
    if (!isStatText(i) || isTimeText(i) || isDateText(i)) continue
    const barValue = nodes.some(
      (b) =>
        b.el.type === 'shape' &&
        ((b.h <= 2.5 * n.h &&
          b.w > 2 * b.h &&
          overlapY(b, n) > 0.4 * Math.min(b.h, n.h) &&
          (Math.abs(b.x + b.w - n.x) < 0.08 * W || Math.abs(n.x + n.w - b.x) < 0.08 * W)) ||
          (b.w < 0.25 * W &&
            b.h > 1.5 * b.w * 0.5 &&
            overlapX(b, n) > 0.5 * Math.min(n.w, b.w) &&
            (Math.abs(b.y - (n.y + n.h)) < n.h || Math.abs(n.y - (b.y + b.h)) < n.h))),
    )
    if (inSeries(n, live) || (barValue && i.size <= 1.6 * Math.max(bodySize, medianSize))) {
      set(n, 'label')
      continue
    }
    const currency = CURRENCY_RE.test(i.text)
    if (currency && i.size < bodySize * 1.5) set(n, 'price')
    else if (i.size >= medianSize * 1.25 || i.size >= 0.045 * Math.min(W, screenH))
      set(n, category === 'calendar' || category === 'planner' ? 'date' : 'stat')
  }
  for (const n of freeTexts()) {
    const i = n.info
    if (isQuoteText(i)) {
      set(n, 'quote')
      const by = freeTexts()
        .filter(
          (m) =>
            m.y >= n.y + n.h * 0.5 &&
            m.y - textBottom(n) < Math.max(4 * m.info.size + 40, 0.3 * H) &&
            overlapX(m, n) > 0 &&
            m.info.chars <= 80 &&
            m.info.paras.length <= 2 &&
            (ATTRIBUTION_RE.test(m.info.text) || m.info.size < i.size),
        )
        .sort((a, b) => a.y - b.y)[0]
      if (by) set(by, 'attribution')
    }
  }
  for (const n of freeTexts())
    if (
      ATTRIBUTION_RE.test(n.info.text) &&
      n.info.chars <= 60 &&
      live.some((m) => roleOf(m) === 'quote')
    )
      set(n, 'attribution')
  for (const n of freeTexts()) {
    const i = n.info
    if (i.chars > 32 || i.paras.length > 1) continue
    const button = 1.6 * Math.max(bodySize, medianSize)
    if (
      isCtaShape(n, nodes, button, W) ||
      (/[→›»➜➔↗]\s*$/u.test(i.text) && i.chars <= 28 && i.size <= button)
    )
      set(n, 'cta')
  }

  // ── locations: explicit labels, addresses, or short venues near an event date
  for (const n of freeTexts()) {
    const i = n.info
    if (
      i.chars > 80 ||
      i.paras.length > 2 ||
      i.size > Math.max(bodySize, medianSize) * 1.2 ||
      isDateText(i) ||
      isTimeText(i)
    )
      continue
    const explicit = /^(?:📍|📌|location\s*:|venue\s*:|where\s*:)/iu.test(i.text)
    const address = i.digits > 0 && LOCATION_RE.test(i.text)
    const nearDate = live.some(
      (m) =>
        m !== n &&
        (isDateText(m.info) || isTimeText(m.info)) &&
        Math.abs(cy(m) - cy(n)) < H * 0.25 &&
        overlapX(m, n) > 0,
    )
    const venue =
      LOCATION_RE.test(i.text) &&
      !/[.!?。！？]$/u.test(i.text) &&
      !/^\p{Ll}/u.test(i.text) &&
      !/^(?:visit|check|confirm|keep|choose|discover|explore|learn|join|bring|record)\b|\b(?:presents|invites|director|programme?|fellowship|collective)\b/iu.test(
        i.text,
      ) &&
      !['brand', 'name', 'role-title'].includes(/** @type {string} */ (n.hint)) &&
      ['invitation', 'poster', 'flyer', 'announcement', 'ticket', 'banner'].includes(category) &&
      i.paras.every((p) => p.trim().split(/\s+/u).length <= 8) &&
      nearDate
    if (explicit || address || venue) set(n, 'location')
  }

  // ── the title: the most prominent words, nearer the top
  const titleCandidates = freeTexts().filter(
    (n) =>
      !isStatText(n.info) &&
      n.info.chars <= 160 &&
      n.info.letters > 0 &&
      !isListText(n.el, n.info, Math.min(bodySize, medianSize)),
  )
  const hinted = titleCandidates.filter((n) => n.hint === 'title')
  const score = (n) =>
    n.info.prominence * (1.15 - 0.3 * Math.min(1, n.y / H)) * (n.info.chars <= 2 ? 0.6 : 1)
  const bestOf = (xs) => [...xs].sort((a, b) => score(b) - score(a) || a.y - b.y)[0]
  let title = bestOf(titleCandidates)
  // an id that says "title" wins when it is nearly as prominent
  const bestHinted = bestOf(hinted)
  if (bestHinted && title && score(bestHinted) >= score(title) * 0.7) title = bestHinted
  const hasTitle = live.some((n) => roleOf(n) === 'title')
  const roomForTitle =
    title &&
    !hasTitle &&
    (title.info.prominence >= medianSize * 1.15 ||
      title.hint === 'title' ||
      (live.some((n) => roleOf(n) === 'stat') &&
        title.info.size >= 0.05 * Math.min(W, screenH) &&
        !/^\p{Ll}/u.test(title.info.text)) ||
      (title.info.prominence >= medianSize &&
        !live.some((n) => roleOf(n) === 'stat') &&
        (live.filter(isFree).length <= 2 ||
          // the largest of words set alike, unless a figure leads the page
          title.info.prominence >= Math.max(...live.filter(isFree).map((n) => n.info.prominence)))))
  if (roomForTitle) set(title, 'title')
  // a figure's label: the nearest short text below it (or beside it)
  for (const s of live.filter((n) => roleOf(n) === 'stat')) {
    const label = freeTexts()
      .filter(
        (n) =>
          n.info.chars <= 90 &&
          n.info.paras.length <= 2 &&
          !/[.!?。！？]$/u.test(n.info.text) &&
          !isDateText(n.info) &&
          !isTimeText(n.info) &&
          n.info.size < s.info.size * 0.8 &&
          ((n.y >= s.y + s.h * 0.4 && n.y - (s.y + s.h) < 2 * s.info.size && overlapX(n, s) > 0) ||
            (n.y >= s.y &&
              n.y - (s.y + s.h) < 2 * s.info.size &&
              n.x >= s.x + s.w - 4 &&
              n.x - (s.x + s.w) < 1.5 * s.info.size)),
      )
      .sort(
        (a, b) => Math.hypot(cx(a) - cx(s), a.y - s.y) - Math.hypot(cx(b) - cx(s), b.y - s.y),
      )[0]
    if (label) set(label, 'stat-label')
  }
  if (roomForTitle) {
    const T = title
    // the kicker just above it, the subtitle just below
    const near = freeTexts().filter((n) => overlapX(n, T) > 0 || Math.abs(n.x - T.x) < 0.05 * W)
    const eyebrow = near
      .filter(
        (n) =>
          textBottom(n) <= T.y + 0.3 * T.info.size &&
          T.y - textBottom(n) < Math.max(1.6 * T.info.size, 0.06 * H) &&
          n.info.size <= 0.7 * T.info.size &&
          n.info.paras.length === 1 &&
          n.info.chars <= 60,
      )
      .sort((a, b) => b.y - a.y)[0]
    if (eyebrow) set(eyebrow, isDateText(eyebrow.info) ? 'date' : 'eyebrow')
    const subtitle = near
      .filter(
        (n) =>
          n.y >= T.y + T.h * 0.5 &&
          n.y - textBottom(T) < Math.max(1.8 * T.info.size, 0.08 * H) &&
          n.info.size >= 0.22 * T.info.size &&
          n.info.size <= 0.85 * T.info.size &&
          n.info.lines <= 3 &&
          n.info.chars <= 140 &&
          !isListText(n.el, n.info, Math.min(bodySize, medianSize)) &&
          !isDateText(n.info) &&
          !isContactText(n.info) &&
          !(n.hint === 'body' && kind === 'deck' && ctx.pageIndex > 0) &&
          !inRowOrColumn(n, live) &&
          // not one of two columns under the title
          !live.some(
            (m) =>
              m !== n && m !== T && overlapY(m, n) > 0.5 * Math.min(m.h, n.h) && !overlapX(m, n),
          ),
      )
      .sort((a, b) => a.y - b.y)[0]
    if (
      subtitle &&
      (subtitle.info.size >= bodySize * 1.05 ||
        subtitle.info.chars <= 90 ||
        subtitle.hint === 'subtitle')
    )
      set(subtitle, 'subtitle')
  }
  // ── people under their photos: name, then job
  for (const img of images) {
    if (!isPortrait(img, images, ctx)) continue
    const below = live
      .filter((n) => isFree(n) || roleOf(n) === 'name')
      .filter(
        (n) =>
          n.y >= img.y + img.h * 0.6 &&
          n.y - (img.y + img.h) < Math.max(80, 0.12 * H) &&
          overlapX(n, img) > Math.min(n.w, img.w) * 0.5 &&
          n.info.chars <= 50 &&
          n.info.paras.length <= 2,
      )
      .sort((a, b) => a.y - b.y)
    const beside = live
      .filter((n) => isFree(n) || roleOf(n) === 'name')
      .filter(
        (n) =>
          ((n.x >= img.x + img.w - 4 && n.x - (img.x + img.w) < 0.08 * W) ||
            (n.x + n.w <= img.x + 4 && img.x - (n.x + n.w) < 0.08 * W)) &&
          n.y >= img.y - 10 &&
          n.y < img.y + img.h * 0.6 &&
          n.info.chars <= 50 &&
          n.info.paras.length <= 2,
      )
      .sort((a, b) => a.y - b.y)
    const [first, second] = below.length ? below : beside
    if (!first || (roleOf(first) !== 'name' && (first.info.digits || first.info.chars > 30)))
      continue
    set(first, 'name')
    if (second && second.info.size <= first.info.size && second.info.chars <= 60)
      set(second, 'role-title')
  }

  // other words an id calls a title are headings
  for (const n of freeTexts()) if (n.hint === 'title') set(n, 'heading')

  // ── dates, times and places by their words
  for (const n of freeTexts()) {
    if (isDateText(n.info)) set(n, 'date')
    else if (isTimeText(n.info)) set(n, 'time')
  }

  // ── lists
  for (const n of freeTexts())
    if (isListText(n.el, n.info, Math.min(bodySize, medianSize))) set(n, 'list')

  // ── headings: a larger or bolder short line with smaller text under it
  const titleSize = live.find((n) => roleOf(n) === 'title')?.info.size ?? Infinity
  for (const n of freeTexts()) {
    const i = n.info
    if (i.chars > 70 || i.lines > 3 || !i.letters || i.chars < 3) continue
    const under = live.find(
      (m) =>
        m !== n &&
        m.y >= n.y + n.h * 0.5 &&
        m.y - textBottom(n) < Math.max(3 * i.size, 0.1 * H) &&
        overlapX(m, n) > Math.min(m.w, n.w) * 0.3 &&
        (m.info.size < i.size * 0.92 || (i.bold && !m.info.bold && m.info.size <= i.size)) &&
        (m.info.chars > i.chars || m.info.lines > 1),
    )
    const big = i.size >= Math.max(bodySize, medianSize) * 1.2 && i.size < titleSize
    // a bold row head with its longer, lighter text beside it
    const beside = live.find(
      (m) =>
        m !== n &&
        overlapY(m, n) > 0 &&
        m.y >= n.y - 0.5 * i.size &&
        m.x >= n.x + n.w - 4 &&
        m.x - (n.x + n.w) < 0.12 * W &&
        i.bold &&
        !m.info.bold &&
        m.info.chars >= 2 * i.chars,
    )
    if ((under && (big || (i.bold && i.size >= medianSize * 0.9))) || (beside && i.chars <= 40))
      set(n, 'heading')
  }
  for (const n of live.filter((m) => roleOf(m) === 'heading' && !m.el.role))
    for (const peer of peersOf(n, freeTexts())) if (peer.info.chars <= 70) set(peer, 'heading')
  applyHints(true)

  // ── captions: small words just under a picture
  for (const img of images) {
    const cap = freeTexts()
      .filter(
        (n) =>
          n.y >= img.y + img.h - 4 &&
          n.y - (img.y + img.h) < Math.max(36, 0.05 * H) &&
          overlapX(n, img) > n.w * 0.5 &&
          n.info.size <= Math.max(bodySize, medianSize) &&
          n.info.lines <= 3,
      )
      .sort((a, b) => a.y - b.y)[0]
    if (cap) set(cap, 'caption')
  }

  // ── the bottom band: footers
  for (const n of freeTexts()) {
    const i = n.info
    const bottomBand = kind === 'site' ? n.y > H - Math.min(260, 0.1 * H) : n.y > 0.9 * H
    if (bottomBand && i.size <= Math.max(bodySize, medianSize) && i.chars <= 200) set(n, 'footer')
  }

  // ── what is left: reading text or a short label
  const left = freeTexts()
  const reading = (i) =>
    i.lines >= 2 || i.chars >= 50 || (i.chars >= 12 && /[.!?。！？]\s*$/u.test(i.text))
  for (const n of left) {
    const i = n.info
    if (reading(i) || peersOf(n, left).some((m) => reading(m.info))) set(n, 'body')
    else if (i.prominence >= medianSize * 1.6 && !live.some((m) => roleOf(m) === 'title'))
      set(n, 'title')
    else set(n, 'label')
  }

  // ── groups: repeated cards are a collection; a band of a site page is a section
  // a role-less auto-layout row or column inside a collection is part of it: the validator
  // counts the collection's items through it (docs/spec/auto-layout.md)
  const layoutWrapper = (n) => !n.el.role && (n.el.autoLayout || n.el.scaleContent)
  const insideCollection = (n) => {
    let p = n.parent
    while (p && layoutWrapper(p)) p = p.parent
    return !!p && roleOf(p) === 'collection'
  }
  for (const node of nodes) {
    if (node.el.type !== 'group') continue
    if (layoutWrapper(node) && insideCollection(node)) continue
    // only groups that can be items: no decoration, no other role
    const kids = nodes
      .filter(
        (n) =>
          n.parent === node &&
          n.el.type === 'group' &&
          n.el.deco === undefined &&
          [undefined, 'item'].includes(roleOf(n)),
      )
      .map((n) => n.el)
    const sig = (g) =>
      g.children
        .map((c) => c.type)
        .sort()
        .join(',')
    const counts = new Map()
    for (const k of kids) counts.set(sig(k), (counts.get(sig(k)) ?? 0) + 1)
    const [top] = [...counts.entries()].sort((a, b) => b[1] - a[1])
    if (top && top[1] >= 2) {
      set(node, 'collection')
      for (const n of nodes)
        if (n.parent === node && n.el.type === 'group' && sig(n.el) === top[0]) set(n, 'item')
    }
  }
  if (kind === 'site') {
    const bands = nodes.filter(
      (n) => !n.parent && n.el.type === 'group' && n.w >= 0.9 * W && !roleOf(n),
    )
    bands.forEach((band, i) => {
      const inside = nodes.filter((n) => n !== band && isUnder(n, band))
      const has = (r) => inside.filter((n) => roleOf(n) === r).length
      let section = 'features'
      if (band.y < 20 && band.h < 160) section = 'nav'
      else if (i === bands.length - 1 && band.y + band.h >= H - 20) section = 'footer'
      else if (has('price') >= 2) section = 'pricing'
      else if (has('quote')) section = 'testimonial'
      else if (has('name') >= 2) section = 'team'
      else if (has('contact') >= 1 && has('body') <= 1) section = 'contact'
      else if (has('picture') >= 3 && has('body') <= 1) section = 'gallery'
      else if (band.y < screenH && has('title')) section = 'hero'
      else if (has('cta') && inside.length <= 6) section = 'cta'
      set(band, 'section', { section })
    })
  }

  return { roles, nodes, images, live, H, W, roleOf }
}

function isUnder(node, ancestor) {
  for (let p = node.parent; p; p = p.parent) if (p === ancestor) return true
  return false
}

/** a short text sitting on a button: a filled pill or rounded box hugging it */
function isCtaShape(n, nodes, maxSize = Infinity, pageW = Infinity) {
  if (n.info.size > maxSize) return false
  return nodes.some((s) => {
    if (s.el.type !== 'shape' || s.order > n.order) return false
    if (
      ![
        'pill',
        'rounded-rect',
        'rounded-rectangle',
        'stadium',
        'capsule',
        'rect',
        'ellipse',
      ].includes(s.el.shapeId)
    )
      return false
    const filled =
      (typeof s.el.fill === 'string' &&
        s.el.fill !== 'transparent' &&
        !/,\s*0\)$/.test(s.el.fill)) ||
      (s.el.strokeWidth ?? 0) > 0
    if (!filled) return false
    if (!contains(s, { x: cx(n) - 1, y: cy(n) - 1, w: 2, h: 2 }, 0)) return false
    const lineH = n.info.size * (n.el.lineHeight ?? 1.2)
    const textW = lineWidth(n.info.text, n.info.size, n.el.letterSpacing)
    if (s.h > Math.max(3.2 * lineH, 90) || s.w > 0.5 * pageW) return false
    // a button hugs its words, or centres them
    const centred = n.el.align === 'center' && Math.abs(cx(n) - cx(s)) < 0.1 * s.w
    if (!centred && s.w > 2.2 * textW + 80) return false
    if (s.w > Math.max(4 * textW, 480)) return false
    // a plain rectangle only when it is a button's size
    if (
      s.el.shapeId === 'rect' &&
      !((n.info.bold || n.info.upper) && n.info.chars <= 24 && s.h <= 2.5 * lineH)
    )
      return false
    return n.info.chars >= 2
  })
}

function nearPortrait(n, images) {
  return images.some(
    (img) =>
      overlapX(n, img) > Math.min(n.w, img.w) * 0.4 &&
      n.y >= img.y + img.h * 0.5 &&
      n.y - (img.y + img.h) < 120,
  )
}

/** a photo frame of a person: round, named so, or one of a row of like frames on a team page */
function isPortrait(img, images, ctx) {
  const words = imageWords(img.el)
  if ([...words].some((w) => PORTRAIT_WORDS.has(w))) return true
  if (img.el.radius === 'circle' && img.w < 0.45 * ctx.t.width) return true
  // a deck's row of empty photo frames with a short name under each
  if (ctx.kind === 'deck' && !img.el.src) {
    const peers = images.filter(
      (o) =>
        o !== img &&
        !o.el.src &&
        Math.abs(o.w - img.w) < 4 &&
        Math.abs(o.h - img.h) < 4 &&
        (Math.abs(o.y - img.y) < 8 || Math.abs(o.x - img.x) < 8),
    )
    if (peers.length && img.w < 0.4 * ctx.t.width) return true
  }
  if (ctx.teamPage) {
    const peers = images.filter(
      (o) =>
        o !== img &&
        Math.abs(o.w - img.w) < 4 &&
        Math.abs(o.h - img.h) < 4 &&
        Math.abs(o.y - img.y) < 8,
    )
    return peers.length >= 1
  }
  return false
}

const KIND_OF_CATEGORY = { presentation: 'deck', website: 'site', 'mobile-app': 'app' }

/** the page role of a deck page, from its name, place and roles */
function deckPageRole(page, i, n, info) {
  if (i === 0) return 'title'
  const byName = nameRole(page.name, DECK_NAME_ROLES)
  if (byName && byName !== 'two-content') return byName
  const { live, images, roleOf, W, H } = info
  const count = (r) => live.filter((x) => roleOf(x) === r).length
  const title = live.find((x) => roleOf(x) === 'title')
  const titleText = title?.info.text ?? ''
  if (i === 0) return 'title'
  const anyContact = live.some((x) => isContactText(x.info))
  if (i === n - 1 && n >= 3 && (CLOSING_TEXT(titleText) || anyContact || count('cta')))
    return 'closing'
  const byTitle = nameRole(
    titleText,
    DECK_NAME_ROLES.filter(([r]) => r !== 'title' && r !== 'picture' && r !== 'section'),
  )
  if (byTitle && byTitle !== 'stats' && byTitle !== 'two-content') return byTitle
  if (count('name') >= 2) return 'team'
  if (count('quote') && count('stat') < 2) return 'quote'
  if (count('date') >= 3) return 'timeline'
  if (count('time') >= 3) return 'agenda'
  if (
    count('stat') >= 2 ||
    (count('stat') === 1 &&
      live.find((x) => roleOf(x) === 'stat').info.size >= (title?.info.size ?? 0))
  )
    return 'stats'
  const bigPicture = images.some((img) => (img.w * img.h) / (W * H) >= 0.4)
  const reading = count('body') + count('list') + count('heading')
  if (i === n - 1 && n >= 3) return 'closing'
  if (bigPicture && reading <= 1 && count('picture') <= 2) return 'picture'
  // two columns of the same make: headings side by side
  const heads = live.filter((x) => roleOf(x) === 'heading')
  if (
    heads.length === 2 &&
    Math.abs(heads[0].y - heads[1].y) < 0.05 * H &&
    Math.abs(cx(heads[0]) - cx(heads[1])) > 0.3 * W
  )
    return byTitle === 'comparison' ? 'comparison' : 'two-content'
  const extras = live.filter(
    (x) =>
      !['title', 'eyebrow', 'subtitle', 'page-number', 'brand', 'footer', 'date'].includes(
        roleOf(x),
      ),
  )
  if (title && extras.length <= 1 && count('picture') <= 1 && reading === 0) return 'section'
  return 'content'
}

function sitePageRole(page, i, info) {
  const byName = nameRole(page.name, SITE_NAME_ROLES)
  if (byName) return byName
  if (i === 0) return 'home'
  const count = (r) => info.live.filter((x) => info.roleOf(x) === r).length
  if (count('price') >= 3) return 'pricing'
  if (count('contact') >= 2) return 'contact'
  return 'other'
}

function appPageRole(page, i, info) {
  const byName = nameRole(page.name, APP_NAME_ROLES) ?? nameRole(page.id, APP_NAME_ROLES)
  if (byName) return byName
  const { live, images, nodes, roleOf, H } = info
  const content = live.filter(
    (n) => !['nav', 'brand', 'footer', 'cta', 'page-number'].includes(roleOf(n)) && n.y < H * 0.86,
  )
  const title = content.find((n) => roleOf(n) === 'title')
  const byTitle = nameRole(title?.info.text.replace(/\s+/g, ' '), APP_NAME_ROLES)
  if (byTitle) return byTitle
  if (content.some((n) => roleOf(n) === 'name') && images.some((img) => img.el.radius === 'circle'))
    return 'profile'
  // Input blanks are visible in static prototypes, including ones without a form name.
  if (content.filter((n) => /_{3,}|[.…]{3,}/u.test(n.info.text)).length >= 2) return 'form'
  if (nodes.some((n) => roleOf(n) === 'collection') || content.some((n) => roleOf(n) === 'list'))
    return 'list'
  const entries = content.filter((n) => n !== title && n.info.chars <= 60 && n.info.lines <= 2)
  if (
    entries.some(
      (n) =>
        peersOf(n, entries).filter(
          (m) => Math.abs(m.x - n.x) <= 6 && Math.abs(m.y - n.y) >= Math.min(m.h, n.h),
        ).length >= 2,
    )
  )
    return 'list'
  if (
    title &&
    (content.some((n) => roleOf(n) === 'body') ||
      images.some((img) => img.w * img.h >= info.W * H * 0.12))
  )
    return 'detail'
  if (i === 0) return live.filter((n) => roleOf(n) === 'nav').length >= 3 ? 'home' : 'onboarding'
  return 'other'
}

/**
 * Propose roles for every page and element of a template that has none yet.
 * Returns { pages: [{ index, role?, elements: [{ path, role, section? }] }] }.
 */
export function inferRoles(t) {
  const kind = KIND_OF_CATEGORY[t.category] ?? 'design'
  const pageCount = t.pages.length
  // texts that recur at one place on several pages: running headers and footers
  const repeated = new Map()
  for (const page of t.pages) {
    const seen = new Set()
    for (const node of flatten(page.elements ?? []))
      if (node.el.type === 'text') {
        const key = `${String(node.el.text ?? '').trim()}@${Math.round(node.x / 20)},${Math.round(node.y / 20)}`
        if (!seen.has(key)) repeated.set(key, (repeated.get(key) ?? 0) + 1)
        seen.add(key)
      }
  }
  const pages = t.pages.map((page, index) => {
    const teamPage =
      kind === 'deck' && (nameRole(page.name, DECK_NAME_ROLES) === 'team' || teamTitle(page))
    const info = inferPage(t, page, { t, pageIndex: index, pageCount, repeated, kind, teamPage })
    let role
    if (page.role === undefined) {
      if (kind === 'deck') role = deckPageRole(page, index, pageCount, info)
      else if (kind === 'site') role = sitePageRole(page, index, info)
      else if (kind === 'app') role = appPageRole(page, index, info)
    }
    const elements = []
    for (const [node, r] of info.roles) elements.push({ path: node.path, ...r })
    elements.sort((a, b) => cmpPath(a.path, b.path))
    return { index, ...(role ? { role } : {}), elements }
  })
  return { pages }
}

/** a deck page whose largest words name its people ("Team" in any language) */
function teamTitle(page) {
  const texts = flatten(page.elements ?? []).filter((n) => n.el.type === 'text')
  const top = texts.sort((a, b) => (b.el.fontSize ?? 0) - (a.el.fontSize ?? 0))[0]
  const team = /** @type {[string, (s: string) => boolean]} */ (
    DECK_NAME_ROLES.find(([r]) => r === 'team')
  )[1]
  return (
    (!!top && team(String(top.el.text ?? ''))) ||
    texts.some((n) => String(n.el.text ?? '').length <= 30 && team(String(n.el.text ?? '')))
  )
}

function cmpPath(a, b) {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i]
  return a.length - b.length
}

/** Apply inferred roles to a parsed template (for tests and reports). */
export function applyRoles(t, inferred) {
  const out = structuredClone(t)
  for (const p of inferred.pages) {
    const page = out.pages[p.index]
    if (p.role) page.role = p.role
    for (const e of p.elements) {
      let list = page.elements
      let el
      for (const i of e.path) {
        el = list[i]
        list = el.children
      }
      el.role = e.role
      if (e.section) el.section = e.section
    }
  }
  return out
}

// ───────────────────────── writing roles into the JSON text, keeping its format

/**
 * A JSON parse that keeps where each value starts and ends, and each object's members
 * in order: { type, start, end, members?: [{ key, keyStart, valueStart, value }], items? }.
 */
export function parseWithOffsets(text) {
  let i = 0
  const ws = () => {
    while (i < text.length && /\s/.test(text[i])) i++
  }
  const str = () => {
    const start = i
    i++
    while (text[i] !== '"') i += text[i] === '\\' ? 2 : 1
    i++
    return { type: 'string', start, end: i, value: JSON.parse(text.slice(start, i)) }
  }
  const value = () => {
    ws()
    const start = i
    const c = text[i]
    if (c === '{') {
      i++
      const members = []
      ws()
      if (text[i] === '}') {
        i++
        return { type: 'object', start, end: i, members }
      }
      for (;;) {
        ws()
        const k = str()
        ws()
        i++ // :
        const v = value()
        members.push({
          key: k.value,
          keyStart: k.start,
          keyEnd: k.end,
          valueStart: v.start,
          value: v,
        })
        ws()
        if (text[i] === ',') {
          i++
          continue
        }
        i++ // }
        return { type: 'object', start, end: i, members }
      }
    }
    if (c === '[') {
      i++
      const items = []
      ws()
      if (text[i] === ']') {
        i++
        return { type: 'array', start, end: i, items }
      }
      for (;;) {
        items.push(value())
        ws()
        if (text[i] === ',') {
          i++
          continue
        }
        i++ // ]
        return { type: 'array', start, end: i, items }
      }
    }
    if (c === '"') return str()
    while (i < text.length && /[^\s,\]}]/.test(text[i])) i++
    return { type: 'literal', start, end: i }
  }
  return value()
}

export const member = (obj, key) => obj.members.find((m) => m.key === key)

/** the text to insert so that `fields` sit right after the object's "id" member */
export function insertion(text, obj, fields) {
  const idx = obj.members.findIndex((m) => m.key === 'id')
  const at = idx >= 0 ? idx : 0
  const m = obj.members[at]
  const colon = text.slice(m.keyEnd, m.valueStart)
  const pairs = fields.map(([k, v]) => `${JSON.stringify(k)}${colon}${JSON.stringify(v)}`)
  if (at + 1 < obj.members.length) {
    const next = obj.members[at + 1]
    const sep = text.slice(m.value.end, next.keyStart)
    return { pos: next.keyStart, str: pairs.map((p) => p + sep).join('') }
  }
  const prev = obj.members[at - 1]
  const sep = prev ? text.slice(prev.value.end, m.keyStart) : ', '
  return { pos: m.value.end, str: pairs.map((p) => sep + p).join('') }
}

/**
 * Write inferred roles into a template's JSON text: each `role` (and `section`) goes
 * right after the element's or page's "id", in the file's own spacing; nothing else
 * changes. Elements and pages that already have a role keep it.
 */
export function writeRoles(text, inferred) {
  const root = parseWithOffsets(text)
  const pagesNode = member(root, 'pages').value
  const edits = []
  for (const p of inferred.pages) {
    const pageNode = pagesNode.items[p.index]
    if (p.role && !member(pageNode, 'role'))
      edits.push(insertion(text, pageNode, [['role', p.role]]))
    for (const e of p.elements) {
      let list = member(pageNode, 'elements').value
      let node
      for (const i of e.path) {
        node = list.items[i]
        list = member(node, 'children')?.value
      }
      if (member(node, 'role')) continue
      const fields = [['role', e.role]]
      if (e.section && !member(node, 'section')) fields.push(['section', e.section])
      edits.push(insertion(text, node, fields))
    }
  }
  edits.sort((a, b) => b.pos - a.pos)
  let out = text
  for (const e of edits) out = out.slice(0, e.pos) + e.str + out.slice(e.pos)
  return out
}

/** Refresh automatic roles using the pre-annotation template as the authored source. */
export function refreshRoles(text, authored) {
  const current = JSON.parse(text)
  const authoredPages = new Map(authored.pages.map((p) => [p.id, p]))
  const keepRole = (node, source) => {
    if (source?.role !== undefined) node.role = source.role
    else delete node.role
  }
  for (const page of current.pages) {
    const source = authoredPages.get(page.id)
    keepRole(page, source)
    const elements = new Map(flatten(source?.elements ?? []).map((n) => [n.el.id, n.el]))
    for (const n of flatten(page.elements)) keepRole(n.el, elements.get(n.el.id))
  }
  const inferred = inferRoles(current)
  // Refresh only roles. Section fields belong to the template's existing structure.
  for (const p of inferred.pages) for (const e of p.elements) delete e.section
  const result = applyRoles(current, inferred)
  const root = parseWithOffsets(text)
  const edits = []
  const update = (obj, role) => {
    const old = member(obj, 'role')
    if (old && role !== undefined) {
      if (old.value.value !== role)
        edits.push({ pos: old.value.start, end: old.value.end, str: JSON.stringify(role) })
    } else if (old) {
      const i = obj.members.indexOf(old)
      const next = obj.members[i + 1]
      const previous = obj.members[i - 1]
      edits.push({
        pos: next ? old.keyStart : (previous?.value.end ?? old.keyStart),
        end: next ? next.keyStart : old.value.end,
        str: '',
      })
    } else if (role !== undefined) edits.push(insertion(text, obj, [['role', role]]))
  }
  const visit = (list, elements) =>
    elements.forEach((el, i) => {
      const node = list.items[i]
      update(node, el.role)
      if (el.type === 'group') visit(member(node, 'children').value, el.children)
    })
  const pages = member(root, 'pages').value.items
  result.pages.forEach((page, i) => {
    update(pages[i], page.role)
    visit(member(pages[i], 'elements').value, page.elements)
  })
  edits.sort((a, b) => b.pos - a.pos)
  let out = text
  for (const e of edits) out = out.slice(0, e.pos) + e.str + out.slice(e.end ?? e.pos)
  return out
}
