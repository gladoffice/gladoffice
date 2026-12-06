// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { MONO_FONT_RE, KO_FONT_RE, SEGOE_UI_TEXT_RE } from './font-metrics'
import {
  isBundledFont,
  isFontAvailable,
  fontTableAltName,
  krBatangAltNamed,
  panoseSerifHint,
  krSansVariantSubstituted,
  bizUdSubstituted,
  hgSubstituted,
} from './font-availability'

/** Montserrat family names of Word's cloud-font cache (weight cuts are families of their own) */
const MONTSERRAT_FAMILY_RE =
  /^montserrat(?: (?:thin|extralight|light|medium|semibold|extrabold|black))?$/

/** A font name as the body of a quoted CSS string: quotes, backslashes, separators
 *  and control characters (never part of a real family name) are dropped, so a
 *  name from a document or clipboard payload cannot end the string or the
 *  declaration. */
export function cssFontName(name: string): string {
  // eslint-disable-next-line no-control-regex
  return name.replace(/['"\\;,{}\u0000-\u001f\u007f]/g, '')
}

/**
 * Metric alias (fonts.css) of an Office-private CJK face Chromium cannot see:
 * the stand-in's glyphs under the real face's Word line geometry. Leads the
 * face's chain, and doc-style-css gives paragraphs a strut of the same
 * geometry so CJK stretches and the strut share one line box.
 */
export function wordMetricAliasFace(font: string): string | null {
  const f = font.toLowerCase().normalize('NFKC')
  if (f.includes('dengxian') || f.includes('\u7b49\u7ebf')) return 'DengXian GO'
  if (/p?mingliu|\u7d30\u660e\u9ad4/.test(f)) return 'PMingLiU GO'
  return null
}

/**
 * Names cssFontFamily draws with a calibrated stand-in for Word layout parity whatever
 * is installed: the size-adjusted `* GO` aliases, the bundled real-metric subsets
 * (Poppins, Nanum Gothic, the Korean -Che Latin) and the scaled Arabic aliases. An
 * GladOffice font of the same name must not replace them (docs/spec/fonts.md, Docs).
 */
const CALIBRATED_RE = new RegExp(
  [
    'calibri',
    'aptos',
    'berlin sans fb demi',
    'consolas',
    'century gothic',
    'lucida handwriting',
    'nunito',
    'poppins',
    MONTSERRAT_FAMILY_RE.source,
    'meiryo|メイリオ',
    '^ms (?:ui )?p?(?:gothic|ゴシック|mincho|明朝)$',
    'dengxian|等线',
    'p?mingliu|細明體',
    'nanum ?gothic|나눔 ?고딕',
    '(?:batang|gulim|dotum|gungsuh) ?che\\b|(?:바탕|굴림|돋움|궁서)체',
    '^noto (?:naskh|sans) arabic$',
    '\\b(?:traditional|simplified) arabic\\b',
  ].join('|'),
)

export function hasCalibratedAlias(font: string): boolean {
  const f = font.normalize('NFKC').trim().toLowerCase()
  return SEGOE_UI_TEXT_RE.test(f) || CALIBRATED_RE.test(f)
}

/** Hosted fallbacks for Word faces that may be absent from the device. */
export function hostedFontFallback(font: string): string | undefined {
  return font.trim().toLowerCase() === 'georgia' ? 'Gelasio' : undefined
}

export function cssFontFamily(font: string, followAltName = true): string {
  const f = font.toLowerCase()
  const chain = (...families: string[]) =>
    [...new Set(families)].map((x) => `'${cssFontName(x)}'`).join(',')
  // CJK fallback at chain end (GB2312 subset bundled in fonts.css): no tofu even without system Chinese fonts
  const CJK_SERIF = 'Noto Serif CJK SC'
  const CJK_SANS = 'Noto Sans CJK SC'
  // 'GladOffice Box Drawing' (fonts.css): U+2500 rules would otherwise fall to
  // the fullwidth CJK subset and overflow the column
  const BOX = 'GladOffice Box Drawing'
  if (f.includes('calibri')) return `${chain(font, 'Carlito GO', CJK_SANS)},sans-serif`
  // Aptos (M365 cloud face, never installed locally): line metrics equal
  // Calibri's (Word probe 2026-08-22) but its advances do not, so the
  // size-adjusted Carlito aliases in fonts.css stand in (probe 2026-09-03).
  // 'GladOffice PUA Blank' keeps AI-residue PUA tokens invisible like Word
  // (Carlito would otherwise supply a box .notdef for them).
  if (f.includes('aptos')) {
    // the aliases are calibrated for the body and Display cuts only; Aptos
    // Narrow measures ~Carlito unscaled (0.92x Aptos), Mono/Serif are unprobed
    const alias = /narrow|mono|serif/.test(f)
      ? 'Carlito GO'
      : f.includes('display')
        ? 'Aptos Display GO'
        : 'Aptos GO'
    return `${chain(font, alias, 'GladOffice PUA Blank', CJK_SANS)},sans-serif`
  }
  // math faces would fall to the unknown-name sans fallback; STIX Two Math ships with macOS,
  // and on Windows the declared name resolves natively
  if ((f.includes('cambria') && f.includes('math')) || /stix.*math|latin modern math/.test(f))
    return `${chain(font, 'STIX Two Math', 'Caladea', 'Liberation Serif', BOX, CJK_SERIF)},serif`
  if (f.includes('cambria')) return `${chain(font, 'Caladea', BOX, CJK_SERIF)},serif`
  if (f.includes('times')) return `${chain(font, 'Liberation Serif', BOX, CJK_SERIF)},serif`
  const hostedFallback = hostedFontFallback(font)
  if (hostedFallback)
    return `${chain(font, hostedFallback, 'Noto Serif CJK GO', 'GladOffice PUA Blank')},serif`
  // Palatino Linotype/Book Antiqua ship with Office and Word renders them real
  // (probe 2026-08-23); macOS Palatino matches their Latin widths within 0.2%
  if (f.includes('palatino') || f.includes('book antiqua'))
    return `${chain(font, 'Palatino Linotype', 'Palatino', 'Book Antiqua', BOX, CJK_SERIF)},serif`
  // a missing "Arial MT Black"-style name with a fontTable altName substitutes
  // like any unknown face (Word draws its Courier New alias)
  if (
    (f === 'arial' ||
      f.startsWith('arial ') ||
      /^arial(?:-bold|-italic|-bolditalic)?mt$/.test(f)) &&
    !(followAltName && fontTableAltName(font))
  )
    return `${chain(font, 'Liberation Sans', CJK_SANS)},sans-serif`
  // Berlin Sans FB Demi ships with Office and Word renders it real, a bold
  // display cut 0.953x Arial Bold wide (probe 2026-09-17); the size-adjusted
  // bold alias (fonts.css) stands in where the face is missing. The regular
  // cut is a different (unprobed) weight and keeps the generic fallback
  if (/berlin sans fb demi/.test(f))
    return `${chain(font, 'Berlin Sans FB GO', CJK_SANS)},sans-serif`
  // Segoe UI is an M365 cloud font Word renders real; where it is missing the
  // size-adjusted Helvetica alias (fonts.css) carries its narrower advances
  if (SEGOE_UI_TEXT_RE.test(f))
    return `${chain(font, 'Segoe UI GO', 'Noto Sans CJK GO', 'GladOffice PUA Blank')},sans-serif`
  // Consolas is Office-only: the size-adjusted Menlo alias (fonts.css) carries its advances
  if (f.includes('consolas')) return `${chain(font, 'Consolas GO', CJK_SANS)},monospace`
  // Century Gothic is Office-only too: the per-case size-adjusted Liberation
  // Sans alias (fonts.css) carries its wide lowercase / narrow capitals
  if (f.includes('century gothic'))
    return `${chain(font, 'Century Gothic GO', CJK_SANS)},sans-serif`
  // Lucida Handwriting ships with Office and Windows; elsewhere the per-case
  // size-adjusted Liberation Sans Italic alias (fonts.css) carries its wide script advances
  if (f.includes('lucida handwriting'))
    return `${chain(font, 'Lucida Handwriting GO', CJK_SANS)},sans-serif`
  if (MONO_FONT_RE.test(f))
    return `${chain(font, 'Menlo', 'Courier New', 'Liberation Mono', CJK_SANS)},monospace`
  // Nunito Sans is an Office cloud font Word renders real; the size-adjusted
  // Helvetica alias (fonts.css) matches its advances (probe 2026-08-23)
  if (f.includes('nunito')) return `${chain(font, 'Nunito Sans GO', CJK_SANS)},sans-serif`
  // Poppins is an M365 cloud font Word renders real; the bundled Latin subset
  // (fonts.css) carries its true advances (probe 2026-09-01)
  if (f.includes('poppins')) return `${chain(font, 'GladOffice Poppins', CJK_SANS)},sans-serif`
  // Montserrat is an M365 cloud font Word renders real, ignoring its fontTable
  // altName; the per-class size-adjusted Liberation Sans alias (fonts.css)
  // carries its wide advances. Only the cloud family names qualify: a
  // PostScript-style "Montserrat-Bold" is unknown to Word and keeps the altName
  if (MONTSERRAT_FAMILY_RE.test(f)) return `${chain(font, 'Montserrat GO', CJK_SANS)},sans-serif`
  // Microsoft New Tai Lue ships with Office; its Latin is Segoe-flavored with
  // Arial-class widths (probe 2026-08-23: +0.5% vs Helvetica)
  if (f.includes('new tai lue'))
    return `${chain(font, 'Segoe UI', 'Helvetica', 'Liberation Sans', CJK_SANS)},sans-serif`
  // ZhongSong (STZhongsong, gov-document title font) before the generic SimSun branch
  if (f.includes('中宋') || f.includes('zhongsong'))
    return `${chain(font, 'STZhongsong', 'Songti SC', 'STSong', 'SimSun', CJK_SERIF)},serif`
  // FZ XiaoBiaoSong and KaiTi GB2312/GBK: Word for Mac lacks them and substitutes
  // Microsoft YaHei wholesale (probe 2026-08-23, gov-doc sample confirmed)
  if (
    f.includes('小标宋') ||
    f.includes('xiaobiaosong') ||
    ((f.includes('楷体') || f.includes('kaiti')) && /gb2312|gbk/.test(f))
  )
    return `${chain(font, 'Microsoft YaHei', 'PingFang SC', CJK_SANS)},sans-serif`
  // 'GladOffice Songti SC' (fonts.css local() alias of Songti SC): macOS Chromium
  // refuses synthetic bold for 'Songti SC' by name at weight 600/700; the alias,
  // registered weight-normal only, lets Blink synthesize. Unresolvable elsewhere.
  // SimSun's ASCII is half-width fixed pitch (0.5em); the Songti stand-in is proportional
  if (f.includes('simsun') || f.includes('宋体') || f.includes('nsimsun')) {
    return `${chain(font, 'GladOffice SimSun Latin', 'GladOffice Songti SC', 'STSong', 'SimSun', CJK_SERIF)},serif`
  }
  if (f.includes('simhei') || f.includes('黑体') || f.includes('细黑') || f.includes('xihei'))
    return `${chain(font, 'Heiti SC', 'STHeiti', 'SimHei', 'PingFang SC', CJK_SANS)},sans-serif`
  if (f.includes('yahei') || f.includes('雅黑'))
    return `${chain(font, 'Microsoft YaHei', 'PingFang SC', CJK_SANS)},sans-serif`
  if (f.includes('等线') || f.includes('dengxian'))
    return `${chain(font, 'DengXian GO', 'DengXian', 'PingFang SC', 'Microsoft YaHei', CJK_SANS)},sans-serif`
  if (f.includes('fangsong') || f.includes('仿宋'))
    return `${chain(font, 'STFangsong', 'FangSong', CJK_SERIF)},serif`
  if (f.includes('kaiti') || f.includes('楷体'))
    return `${chain(font, 'STKaiti', 'Kaiti SC', 'KaiTi', CJK_SERIF)},serif`
  if (f.includes('隶书') || f.includes('lisu'))
    return `${chain(font, 'Baoli SC', 'LiSu', CJK_SERIF)},serif`
  // Japanese/Korean/Traditional Chinese: fall back within the same script (win/mac family names as mutual backups) so Han glyphs don't render with Simplified forms.
  // 'GladOffice *' entries are CJK-only local() aliases (fonts.css): the underlying
  // system faces draw Cyrillic/Greek fullwidth, so those scripts must pass through
  const JA_SANS = ['Yu Gothic', 'GladOffice Hiragino Sans', 'Meiryo', 'Noto Sans JP']
  const JA_SERIF = [
    'Yu Mincho',
    'GladOffice Hiragino Mincho',
    'GladOffice MS Mincho',
    'Noto Serif JP',
  ]
  const KO_SANS = ['Malgun Gothic', 'GladOffice Sans KR', 'Apple SD Gothic Neo', 'Noto Sans KR']
  const KO_SERIF = [
    'GladOffice Batang',
    'GladOffice Serif KR',
    'GladOffice Myungjo',
    'Noto Serif KR',
  ]
  const TC_SANS = ['Microsoft JhengHei', 'PingFang TC', 'GladOffice Heiti TC', 'Noto Sans TC']
  // 'GladOffice Fullwidth TC' (fonts.css): fullwidth U+FF0D/FF0F/FF3C/FF3F/FF5E whose Songti TC glyphs look half-width
  // 'GladOffice Songti TC' (fonts.css): weight-normal alias so bold synthesizes like Word's faux-bold PMingLiU
  const TC_SERIF = [
    'GladOffice MingLiU',
    'GladOffice Fullwidth TC',
    'GladOffice Songti TC',
    'Songti TC',
    'Noto Serif TC',
  ]
  const SC_SANS = ['PingFang SC', 'Microsoft YaHei', CJK_SANS]
  const SC_SERIF = ['GladOffice Songti SC', 'STSong', 'SimSun', CJK_SERIF]
  const nfkc = font.normalize('NFKC')
  // Arabic: bundled Noto subsets stand in for missing fonts; Chromium's silent
  // fallback is a Geeza Pro-style UI face, larger and heavier than the naskh
  // serif Word substitutes. Unknown Arabic names default to the naskh chain.
  if (
    /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(font) ||
    // Iranian B/XB/IR faces (B Mitra, B Nazanin, XB Zar…): Word for Mac
    // substitutes all of them with Times New Roman (probe 2026-08-13), so
    // they take the naskh serif chain
    /naskh|kufi|arabic|urdu|geeza|amiri|scheherazade|lateef|harmattan|aldhabi|andalus|nastaliq|al bayan|baghdad|damascus|diwan|farisi|mishafi|nadeem|beirut|\b(?:b|xb|ir)[ -]?(?:mitra|nazanin|titr|lotus|zar|yekan|koodak|roya|badr|homa|traffic|compset)\b|irlotus/i.test(
      nfkc,
    )
  ) {
    // an installed kufi/sans face renders as such; a missing one substitutes to
    // Times New Roman in Word like every other missing Arabic name (probe
    // 2026-09-11: Noto Kufi Arabic list items came back as TimesNewRomanPSMT).
    // The bundled Noto Sans Arabic subset answers the canvas probe but is not
    // an installed face.
    const sans =
      /kufi|sans|dubai|segoe/i.test(nfkc) && !isBundledFont(font) && isFontAvailable(font)
    // Traditional/Simplified Arabic are compact naskh faces Word renders real
    // (M365 cloud fonts); the per-face size-adjusted aliases (fonts.css) carry
    // their advances, other Arabic names keep the unscaled subset
    const compact = /\b(traditional|simplified) arabic\b/i.exec(nfkc)?.[1].toLowerCase()
    // declared Noto Arabic names would resolve to the bundled unscaled subsets
    // (~13% wider than Word); the literal head must go so the 'W' alias wins
    const scaled = /^noto (naskh|sans) arabic$/i.test(nfkc.trim())
    // Word substitutes missing naskh names wholesale with Times New Roman, so
    // ASCII punctuation/digits must take Times shapes, not the Naskh subset's
    // (sunken parens/hyphen). mac/Windows Times carries full Arabic, so on
    // those platforms Arabic letters also resolve here — same face Word uses;
    // the scaled subset below serves platforms without a system Times.
    // Calibrated aliases (compact/scaled) stay as-is.
    const missingSerif = !sans && !compact && !scaled && !isFontAvailable(font)
    const latinHead = missingSerif ? ['Times New Roman', 'Liberation Serif'] : []
    const chainFor = sans
      ? [scaled ? 'Noto Sans Arabic W' : 'Noto Sans Arabic', 'Geeza Pro']
      : [
          ...latinHead,
          // missing serif names: 90% TNR alias (subset shapes 1.125×/1.074×
          // wider than Word's Times, M3 probe); Arabic-Indic digits unscaled
          ...(missingSerif
            ? ['Naskh Digits GO', 'Noto Naskh Arabic TNR']
            : [
                compact
                  ? compact === 'traditional'
                    ? 'Noto Naskh Arabic TA'
                    : 'Noto Naskh Arabic SA'
                  : scaled
                    ? 'Noto Naskh Arabic W'
                    : 'Noto Naskh Arabic',
              ]),
          'Geeza Pro',
          'Al Bayan',
        ]
    return `${chain(...(scaled ? [] : [font]), ...chainFor)},${sans ? 'sans-serif' : 'serif'}`
  }
  // Word substitutes a *missing* East Asian font with the locale's default face —
  // a serif (Mincho/Batang) — regardless of the requested font's classification.
  // Classic Windows faces (Malgun/Meiryo/Yu Gothic...) have solid macOS
  // equivalents in the chains and keep their classification.
  const missingLocally = () => isBundledFont(font) || !isFontAvailable(font)
  // Noto CJK / Source Han / Nanum regional variants route by suffix; the generic
  // fallback tail below would otherwise land them on the bundled Simplified-only subset
  const cjkVariant = /^(?:noto|source han) (sans|serif)(?: cjk)? ?(jp|kr|k|tc|tw|hk|sc|cn)\b/i.exec(
    nfkc,
  )
  if (cjkVariant) {
    const region = cjkVariant[2].toLowerCase()
    const isKr = region === 'kr' || region === 'k'
    const sansSub = isKr && krSansVariantSubstituted(font)
    const serif = /serif/i.test(cjkVariant[1]) || (missingLocally() && !sansSub)
    const chainFor =
      region === 'jp'
        ? serif
          ? JA_SERIF
          : JA_SANS
        : region === 'kr' || region === 'k'
          ? serif
            ? KO_SERIF
            : KO_SANS
          : region === 'sc' || region === 'cn'
            ? serif
              ? SC_SERIF
              : SC_SANS
            : serif
              ? TC_SERIF
              : TC_SANS
    // a bundled face at the chain head would win over the substitution; it stays only as the tail safety net
    const head = isBundledFont(font) ? [] : [font]
    // missing KR names: Word moves Latin/digits to the theme Latin face while
    // hangul stays Batang (M3 probe sample 13); the alias claims printable
    // ASCII only, everything else falls through per glyph. Installed names and
    // Malgun/Batang declares keep the Latin-normalized subsets untouched.
    const krLatin = isKr && missingLocally() && !sansSub ? ['KR Theme Latin GO'] : []
    // Word substitutes a missing face per script, whatever region the name
    // claims: hangul lands on Batang (1em, Word probe 2026-09-06). The
    // SC/TC/JP chains carry no hangul, so without this tail Chromium falls to
    // the system sans (Apple SD Gothic Neo, 0.865em) and lines wrap late
    const hangulTail = !isKr && missingLocally() ? ['GladOffice Batang', 'GladOffice Serif KR'] : []
    return `${chain(...head, ...krLatin, ...chainFor, ...hangulTail)},${serif ? 'serif' : 'sans-serif'}`
  }
  if (
    /[぀-ヿ]|mincho|meiryo|hiragino|osaka|yugoth|yu (gothic|mincho)|ms (ui )?p?(gothic|mincho)|明朝|biz ud|kozuka|小塚|^hg[ps]?(\u6559\u79d1\u66f8|\u884c\u66f8|\u6b63\u6977\u66f8|\u5275\u82f1)/i.test(
      nfkc,
    )
  ) {
    const serif =
      /mincho|\u660e\u671d/i.test(nfkc) && !bizUdSubstituted(font) && !hgSubstituted(font)
    // Meiryo (UI): Word renders the real faces; the range-limited aliases
    // (fonts.css) rescale the Hiragino/Verdana fallbacks to Meiryo advances
    if (/meiryo|メイリオ/i.test(nfkc)) {
      const alias = /(meiryo|メイリオ) ?ui/i.test(nfkc) ? 'Meiryo UI GO' : 'Meiryo GO'
      return `${chain(font, alias, ...JA_SANS)},sans-serif`
    }
    // MS Gothic family renders real in Word (half-width mono Latin / proportional
    // kana); the range-limited aliases (fonts.css) reproduce those advances.
    // MS Mincho (Word probe 2026-09-17: real MS-Mincho, digits 0.5em, fullwidth
    // colon 1em) shares the fixed-pitch Latin alias
    const msGothic = /^ms (ui )?(p)?(gothic|ゴシック)$/i.exec(nfkc.trim())
    const msMincho = /^ms (mincho|\u660e\u671d)$/i.test(nfkc.trim())
    const msAlias = msMincho
      ? ['MS Mincho GO']
      : !msGothic
        ? []
        : msGothic[1]
          ? ['MS UI Gothic GO', 'MS UI Gothic JA GO']
          : msGothic[2]
            ? ['MS PGothic GO', 'MS PGothic JA GO']
            : ['MS Gothic GO']
    return `${chain(font, ...msAlias, ...(serif ? JA_SERIF : JA_SANS))},${serif ? 'serif' : 'sans-serif'}`
  }
  if (
    /[가-힣ᄀ-ᇿ㄰-㆏]|malgun|batang|gulim|dotum|gungsuh|myeongjo|myungjo|nanum|apple (sd )?gothic/i.test(
      nfkc,
    )
  ) {
    // Nanum gothic-class declares: mac Word lays out with the OS downloadable
    // Nanum asset Chromium cannot see (M3 probe sample 19), so the bundled
    // real-metric subset leads the sans chain instead of the Batang-ward
    // substitution. Installed Nanum still resolves at the literal head.
    if (krBatangAltNamed(font)) return `${chain(...KO_SERIF)},serif`
    if (/nanum ?gothic|나눔 ?고딕/i.test(nfkc)) {
      return `${chain(font, 'GladOffice Gothic KR', ...KO_SANS)},sans-serif`
    }
    // -Che fixed-pitch faces render real in Word with half-width Latin
    // (0.5em fixed, probe 2026-08-24); ASCII rides the bundled Che face,
    // hangul falls through to the KR chains (GungsuhChe keeps the
    // calligraphic GungSeo hangul the Gungsuh branch below uses)
    if (/(?:batang|gulim|dotum|gungsuh) ?che\b|(?:바탕|굴림|돋움|궁서)체/i.test(nfkc)) {
      const cheGungsuh = /gungsuh|궁서/i.test(nfkc)
      const cheSerif = cheGungsuh || /batang|바탕/i.test(nfkc)
      return `${chain(font, 'GladOffice Che Latin KR', ...(cheGungsuh ? ['GungSeo'] : []), ...(cheSerif ? KO_SERIF : KO_SANS))},${cheSerif ? 'serif' : 'sans-serif'}`
    }
    // Gungsuh ships with Office (batang.ttc) and Word renders it real; its
    // Latin is typewriter-slab at ~0.58em advances — Courier New is the
    // closest installed face (probe 2026-08-23, +2.8% width). Hangul falls
    // through to the calligraphic GungSeo, then the serif KR chain.
    if (/gungsuh|궁서/i.test(nfkc)) {
      return `${chain(font, 'Courier New', 'GungSeo', ...KO_SERIF)},serif`
    }
    // other vendor faces missing locally follow Word's Batang-ward substitution
    // unless their fontTable PANOSE says sans (Word substitutes Malgun class);
    // Windows core faces (Malgun/Gulim/Dotum) map cleanly to the sans chain
    const knownCore = /malgun|맑은|gulim|굴림|dotum|돋움|apple (sd )?gothic/i.test(nfkc)
    const serif =
      /batang|바탕|myeongjo|myungjo|명조|gungsuh|궁서/i.test(nfkc) ||
      (!knownCore && missingLocally() && panoseSerifHint(font) !== 'sans')
    return `${chain(font, ...(serif ? KO_SERIF : KO_SANS))},${serif ? 'serif' : 'sans-serif'}`
  }
  // DFKai-SB is missing on Word for Mac, which substitutes Microsoft YaHei
  // wholesale (probe 2026-09-23); the Latin alias keeps YaHei's wide digits
  // where YaHei itself is missing. Not gated on availability: macOS lists the
  // name for Apple's on-demand BiauKai asset while drawing nothing with it
  if (/\u6a19\u6977|dfkai/.test(f))
    return `${chain(font, 'Microsoft YaHei', 'GladOffice YaHei Latin', 'PingFang SC', CJK_SANS)},sans-serif`
  if (
    /jhenghei|p?mingliu|biaukai|dfkai|kaiu|正黑|細明|標楷|蘋方|-繁|繁體|pingfang (tc|hk)|(heiti|songti|kaiti) tc/i.test(
      nfkc,
    )
  ) {
    const serif = /mingliu|細明|標楷|biaukai|dfkai|kaiu|songti|kaiti|宋/i.test(nfkc)
    const alias = serif ? wordMetricAliasFace(font) : null
    return `${chain(font, ...(alias ? [alias] : []), ...(serif ? TC_SERIF : TC_SANS))},${serif ? 'serif' : 'sans-serif'}`
  }
  // Ethiopic faces (Nyala/Ebrima/Abyssinica) are missing on macOS; the size-adjusted
  // Kefa alias (fonts.css) re-centers Chromium's ~1.35x-wide Kefa fallback. On
  // Windows the declared name resolves natively ahead of the alias.
  if (/nyala|ebrima|abyssinica|ethiopic/i.test(nfkc)) {
    return `${chain(font, 'GladOffice Ethiopic')},sans-serif`
  }
  // Tamil: Word substitutes missing Tamil families with Latha; the bundled
  // Latha-metric face (fonts.css) keeps line breaks aligned. On Windows the
  // declared name resolves natively ahead of it; macOS system faces stay as
  // coverage tails (the subset ships no Latin letters).
  if (/tamil|latha|vijaya|inaimathi/i.test(nfkc)) {
    return `${chain(font, 'GladOffice Tamil', 'InaiMathi', 'Tamil MN', 'Tamil Sangam MN')},sans-serif`
  }
  // unknown missing font with a fontTable altName: Word substitutes the alias
  // wholesale, so the alias's whole chain follows the declared head. Hei-class
  // aliases are excluded: Word's SimHei-class Latin is half-width, while the
  // Heiti chain's macOS Latin is wide proportional — worse than the plain
  // fallback below, so those keep the name-guess path.
  const altName = followAltName ? fontTableAltName(font) : undefined
  if (altName && !/simhei|黑体|细黑|xihei/.test(altName.toLowerCase())) {
    return `${chain(font)},${cssFontFamily(altName, false)}`
  }
  // unknown font family: fontTable PANOSE decides serif-ness when the font is
  // missing, else guess by name (Song/Ming/Serif → serif fallback)
  const hint = missingLocally() ? panoseSerifHint(font) : undefined
  const serifLike = hint ? hint === 'serif' : /宋|明|serif|song|ming/i.test(font)
  // Latin-named unknown faces take the range-limited CJK tail: the bundled
  // subset covers U+2018/2019/201C/201D at 1em and would otherwise swallow
  // Latin punctuation. CJK-named faces keep the full subset (fullwidth quotes
  // in CJK body text are correct).
  const latinNamed = !/[\u2E80-\u9FFF\uAC00-\uD7A3\uF900-\uFAFF\uFF00-\uFFEF]/.test(nfkc)
  const tail = serifLike
    ? latinNamed
      ? 'Noto Serif CJK GO'
      : CJK_SERIF
    : latinNamed
      ? 'Noto Sans CJK GO'
      : CJK_SANS
  // the GO aliases exclude PUA, so the blank face keeps those codepoints invisible
  // (the full subsets need none: their blank .notdef already draws them)
  const pua = latinNamed ? ['GladOffice PUA Blank'] : []
  return `${chain(font, tail, ...pua)},${serifLike ? 'serif' : 'sans-serif'}`
}

/**
 * Latin-capable head of a font's chain: its families minus the CJK/generic
 * tail, closed by a Latin-range backstop alias of the same class (fonts.css).
 * Word substitutes a missing ascii face with a Latin font — Latin glyphs never
 * render from the eastAsia slot (probe 2026-08-23) — so the backstop keeps
 * Latin text off the EA families when nothing earlier resolves.
 */
function latinChainHead(ascii: string): string[] {
  const fams = cssFontFamily(ascii).split(',')
  const generic = fams[fams.length - 1]
  const latin = fams.filter(
    (fam) =>
      !/noto (sans|serif) cjk/i.test(fam) &&
      !/ JA GO'$/.test(fam) &&
      !/^(serif|sans-serif|monospace)$/.test(fam),
  )
  // mono chains already carry the bundled Liberation Mono
  if (generic !== 'monospace') {
    latin.push(generic === 'serif' ? "'Latin Serif GO'" : "'Latin Sans GO'")
  }
  return latin
}

/** --doc-latin-chain value for a document/style base ascii face (EA-only runs
 *  resolve their Latin glyphs through this inherited var, see cssEaOnlyFontFamily) */
export function docLatinChainCss(ascii: string): string {
  return latinChainHead(ascii).join(',')
}

/** class-matched Latin-range backstop alias for a face's chain */
function latinBackstopFor(font: string): string {
  return cssFontFamily(font).endsWith('sans-serif') ? "'Latin Sans GO'" : "'Latin Serif GO'"
}

/**
 * Fallback chain for a dual-slot run (w:ascii ≠ w:eastAsia): Latin families first,
 * then the full East Asian chain. The Latin part drops its own CJK/generic fallbacks
 * so CJK glyphs fall through to the eastAsia font instead of a lookalike.
 */
export function cssDualFontFamily(ascii: string, eastAsia: string): string {
  if (ascii === eastAsia) return cssFontFamily(ascii)
  // Korean ascii face (e.g. theme latin = Malgun): its fallback chain covers hangul
  // and would swallow the eastAsia font, so keep only the literal family — plus
  // the Latin-range backstop so a missing KO face still keeps Latin off the EA slot
  if (KO_FONT_RE.test(ascii.normalize('NFKC'))) {
    return `'${cssFontName(ascii)}',${latinBackstopFor(ascii)},${cssFontFamily(eastAsia)}`
  }
  return `${latinChainHead(ascii).join(',')},${cssFontFamily(eastAsia)}`
}

/**
 * Chain for a run declaring only w:eastAsia: Word resolves its Latin glyphs
 * through the style-inherited ascii face, never the EA font (probe 2026-08-23,
 * docDefaults and pStyle level both). --doc-latin-chain carries the inherited
 * ascii chain (doc-style-css emits it with every base font-family); the
 * class-matched backstop covers contexts without it.
 */
export function cssEaOnlyFontFamily(ea: string): string {
  const eaChain = cssFontFamily(ea)
  const backstop = eaChain.endsWith('sans-serif') ? "'Latin Sans GO'" : "'Latin Serif GO'"
  return `var(--doc-latin-chain,${backstop}),${eaChain}`
}

/** font-family for a run's declared slots (dual / Latin-only / EA-only) */
/**
 * Glyphless strut face of a declared East Asian run face (doc-style-css emits it
 * with that face's measured ascent/descent; docs/spec/docs-layout-fields.md): it
 * leads the family of a paragraph whose runs all declare fonts, so the strut and
 * the CJK spans share one line box. An undefined name falls through harmlessly.
 */
export function eaStrutFaceName(ea: string): string {
  return `GladOffice Strut ${cssFontName(ea)}`
}

export function cssRunFontFamily(
  ascii: string | null | undefined,
  ea: string | null | undefined,
): string {
  if (ascii && ea) return cssDualFontFamily(ascii, ea)
  if (ea) return cssEaOnlyFontFamily(ea)
  return cssFontFamily(ascii!)
}

/** Text contains complex-script characters (Arabic/Hebrew/Syriac/Thaana/NKo/Indic/Thai), i.e. the w:cs font slot applies */
export function textHasComplexScript(text: string): boolean {
  return /[\u0590-\u05FF\u0600-\u077F\u0780-\u07FF\u08A0-\u08FF\u0900-\u0DFF\u0E00-\u0E7F\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(
    text,
  )
}

/** w:w horizontal scaling approximated as letter-spacing (em, negative = condensed),
 *  weighted by the run text's wide/narrow glyph mix */
export function charScaleEm(text: string, scalePct: number): number {
  let sum = 0
  let n = 0
  for (const ch of text) {
    const cp = ch.codePointAt(0)!
    const wide =
      (cp >= 0x2e80 && cp <= 0x9fff) ||
      (cp >= 0xac00 && cp <= 0xd7af) ||
      (cp >= 0xf900 && cp <= 0xfaff) ||
      (cp >= 0xff00 && cp <= 0xff60) ||
      cp >= 0x20000
    sum += wide ? 1 : 0.52
    n++
  }
  const avg = n > 0 ? sum / n : 0.52
  return Math.round((scalePct / 100 - 1) * avg * 1000) / 1000
}

/** letter-spacing CSS value for a run's w:spacing / w:w pair (null = none) */
/**
 * Word pair-kerns a run only under w:kern and from its half-point threshold up
 * (Chromium kerns by default). undefined = no w:kern in effect; an unknown run
 * size counts as reaching the threshold.
 */
export function wordKerns(
  kernHalfPoints: number | undefined,
  sizeHalfPoints: number | undefined,
): boolean | undefined {
  if (kernHalfPoints === undefined) return undefined
  return kernHalfPoints > 0 && (sizeHalfPoints === undefined || sizeHalfPoints >= kernHalfPoints)
}

export function fontKerningCss(run: {
  kernHalfPoints?: number
  sizeHalfPoints?: number
}): 'normal' | 'none' | null {
  const on = wordKerns(run.kernHalfPoints, run.sizeHalfPoints)
  return on === undefined ? null : on ? 'normal' : 'none'
}

export function runLetterSpacingCss(run: {
  text: string
  charSpacingTwips?: number
  charScalePct?: number
}): string | null {
  const spacingPt = run.charSpacingTwips ? run.charSpacingTwips / 20 : 0
  const scaleEm = run.charScalePct ? charScaleEm(run.text, run.charScalePct) : 0
  if (spacingPt && scaleEm) return `calc(${spacingPt}pt + ${scaleEm}em)`
  if (spacingPt) return `${spacingPt}pt`
  if (scaleEm) return `${scaleEm}em`
  return run.charSpacingTwips === 0 ? '0' : null
}

/**
 * Fallback chain for a run whose text hits the w:cs slot: the cs chain leads
 * (minus its generic tail) so complex-script glyphs use it, then the run's
 * Latin/East Asian chain for everything else.
 */
export function cssCsFontFamily(cs: string, ascii?: string, eastAsia?: string): string {
  // eastAsia-only base: a plain class backstop instead of the --doc-latin-chain
  // var (the merge below splits the base on commas, which a var() cannot survive);
  // Latin glyphs still never render from the EA slot
  const base =
    ascii && eastAsia && ascii !== eastAsia
      ? cssDualFontFamily(ascii, eastAsia)
      : ascii
        ? cssFontFamily(ascii)
        : eastAsia
          ? `${latinBackstopFor(eastAsia)},${cssFontFamily(eastAsia)}`
          : ''
  if (!base) return cssFontFamily(cs)
  const head = cssFontFamily(cs)
    .split(',')
    .filter((f) => !/^(serif|sans-serif|monospace)$/.test(f))
  const baseFams = base.split(',')
  const generic = /^(serif|sans-serif|monospace)$/
  // Bundled Noto Arabic subsets have no Latin letters; splice the run's
  // Latin chain in right after them, before Geeza Pro whose Latin punctuation
  // sits on the Arabic baseline. Arabic glyphs resolve in the subset first, so
  // shaping is unaffected. Full Times entries must sit after the ascii chain
  // (Latin letters belong to the ascii slot per Word; Times only backstops a
  // missing ascii font), but ASCII punctuation/digits belong to the
  // substituted cs font — the unicode-range 'Times Punct GO' alias claims
  // just those ahead of the subset's sunken forms.
  const notoIdx = head.findIndex((f) => /noto (naskh|sans) arabic/i.test(f))
  const latinSub = /times new roman|liberation serif/i
  const pre = head.slice(0, notoIdx + 1)
  const preKept = pre.filter((f) => !latinSub.test(f))
  if (notoIdx >= 0 && pre.some((f) => latinSub.test(f))) preKept.splice(-1, 0, "'Times Punct GO'")
  const merged =
    notoIdx >= 0
      ? [
          ...preKept,
          ...baseFams.filter((f) => !generic.test(f)),
          ...pre.filter((f) => latinSub.test(f)),
          ...head.slice(notoIdx + 1),
          ...baseFams.filter((f) => generic.test(f)),
        ]
      : [...head, ...baseFams]
  return [...new Set(merged)].join(',')
}
