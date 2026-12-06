// SPDX-License-Identifier: Apache-2.0
/**
 * The font table for translated template text (docs/spec/template-semantics.md,
 * Translations): which family draws text in a language. Here, not in the template library,
 * so the design editor's model reaches it without that library
 * (packages/templates/scripts/translations-core.mjs re-exports it; docs/spec/architecture.md,
 * Artboard layers).
 */
import { coversText } from '@gladoffice/fonts/scripts'

const HAN = /\p{Script=Han}/u
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u

/**
 * Families for translated text (the spec's table): by the family's category in the
 * fonts manifest, with named exceptions. `en`, `fr` and `es` share the Latin table.
 */
export const FONT_MAP = {
  zh: {
    needs: 'chinese-simplified',
    byCategory: {
      sans: 'Noto Sans SC',
      serif: 'Noto Serif SC',
      display: 'ZCOOL QingKe HuangYou',
      handwriting: 'Ma Shan Zheng',
      mono: 'Noto Sans SC',
    },
    byFamily: {
      // heavy single-weight faces: a heavy Chinese face, not a regular-weight sans
      Anton: 'ZCOOL QingKe HuangYou',
      'Archivo Black': 'ZCOOL QingKe HuangYou',
      'Bebas Neue': 'ZCOOL QingKe HuangYou',
      'Black Han Sans': 'ZCOOL QingKe HuangYou',
      'Do Hyeon': 'ZCOOL QingKe HuangYou',
      'Russo One': 'ZCOOL QingKe HuangYou',
      // rounded, playful faces
      Jua: 'ZCOOL KuaiLe',
      'Mochiy Pop One': 'ZCOOL KuaiLe',
      'Hachi Maru Pop': 'ZCOOL KuaiLe',
      Huninn: 'ZCOOL KuaiLe',
      // light or geometric display faces read best as the sans
      Comfortaa: 'Noto Sans SC',
      'Funnel Display': 'Noto Sans SC',
      MuseoModerno: 'Noto Sans SC',
      Gabarito: 'Noto Sans SC',
      'Baloo 2': 'Noto Sans SC',
      Grandstander: 'Noto Sans SC',
      Tektur: 'Noto Sans SC',
      Oxanium: 'Noto Sans SC',
      'Poiret One': 'Noto Sans SC',
      'Nixie One': 'Noto Sans SC',
      'Big Shoulders': 'Noto Sans SC',
      // display faces with serifs
      'Yeseva One': 'Noto Serif SC',
      'Cinzel Decorative': 'Noto Serif SC',
      Limelight: 'Noto Serif SC',
      'Abril Fatface': 'Noto Serif SC',
      Forum: 'Noto Serif SC',
      Chonburi: 'Noto Serif SC',
      // Traditional families' Simplified siblings, or a hosted face of the same design
      'Noto Sans TC': 'Noto Sans SC',
      'Noto Serif TC': 'Noto Serif SC',
      'WDXL Lubrifont TC': 'WDXL Lubrifont SC',
      'LXGW WenKai TC': 'GladOffice WenKai GB',
      Iansui: 'GladOffice WenKai GB',
      'Chiron GoRound TC': 'Resource Han Rounded CN',
      // pixel faces: the pixel Chinese face on font1 (zh-TW keeps it; it draws Traditional)
      'Jersey 25': 'Fusion Pixel 12px',
      'Pixelify Sans': 'Fusion Pixel 12px',
      'Press Start 2P': 'Fusion Pixel 12px',
      VT323: 'Fusion Pixel 12px',
      DotGothic16: 'Fusion Pixel 12px',
    },
  },
  'zh-TW': {
    needs: 'chinese-traditional',
    byCategory: {
      sans: 'Noto Sans TC',
      serif: 'Noto Serif TC',
      display: 'Noto Sans TC',
      handwriting: 'LXGW WenKai TC',
      mono: 'Noto Sans TC',
    },
    byFamily: {
      'Noto Sans SC': 'Noto Sans TC',
      'Noto Serif SC': 'Noto Serif TC',
      'Ma Shan Zheng': 'LXGW WenKai TC',
      'Long Cang': 'Iansui',
      'Zhi Mang Xing': 'Iansui',
      'Liu Jian Mao Cao': 'Iansui',
      'ZCOOL KuaiLe': 'Huninn',
      'ZCOOL XiaoWei': 'Noto Serif TC',
      // the same condensed design and advances (Marker Gothic is a third wider)
      'ZCOOL QingKe HuangYou': 'WDXL Lubrifont TC',
      'WDXL Lubrifont SC': 'WDXL Lubrifont TC',
    },
  },
  ja: {
    needs: 'japanese',
    byCategory: {
      sans: 'Noto Sans JP',
      serif: 'Noto Serif JP',
      display: 'Dela Gothic One',
      handwriting: 'Klee One',
      mono: 'Noto Sans JP',
    },
    byFamily: {
      // heavy single-weight faces: a heavy Japanese face
      Anton: 'Dela Gothic One',
      'Archivo Black': 'Dela Gothic One',
      'Bebas Neue': 'Dela Gothic One',
      'Black Han Sans': 'Dela Gothic One',
      'Do Hyeon': 'Dela Gothic One',
      'Russo One': 'Dela Gothic One',
      'ZCOOL QingKe HuangYou': 'Dela Gothic One',
      'WDXL Lubrifont SC': 'Dela Gothic One',
      'WDXL Lubrifont TC': 'Dela Gothic One',
      // rounded faces
      Jua: 'Zen Maru Gothic',
      Huninn: 'Zen Maru Gothic',
      'ZCOOL KuaiLe': 'Zen Maru Gothic',
      'Chiron GoRound TC': 'Zen Maru Gothic',
      'Gowun Dodum': 'Zen Maru Gothic',
      Comfortaa: 'Zen Maru Gothic',
      Fredoka: 'Zen Maru Gothic',
      Nunito: 'Zen Maru Gothic',
      'Baloo 2': 'Zen Maru Gothic',
      Grandstander: 'Zen Maru Gothic',
      // light or geometric display faces read best as the sans
      'Funnel Display': 'Noto Sans JP',
      MuseoModerno: 'Noto Sans JP',
      Gabarito: 'Noto Sans JP',
      Tektur: 'Noto Sans JP',
      Oxanium: 'Noto Sans JP',
      'Poiret One': 'Noto Sans JP',
      'Nixie One': 'Noto Sans JP',
      'Big Shoulders': 'Noto Sans JP',
      // display faces with serifs
      'Yeseva One': 'Noto Serif JP',
      'Cinzel Decorative': 'Noto Serif JP',
      Limelight: 'Noto Serif JP',
      'Abril Fatface': 'Noto Serif JP',
      Forum: 'Noto Serif JP',
      Chonburi: 'Noto Serif JP',
      'ZCOOL XiaoWei': 'Noto Serif JP',
      // brush faces
      'Ma Shan Zheng': 'Yuji Syuku',
      'Zhi Mang Xing': 'Yuji Syuku',
      'Long Cang': 'Yuji Syuku',
      'Liu Jian Mao Cao': 'Yuji Syuku',
      'Nanum Brush Script': 'Yuji Syuku',
      // pixel faces
      'Jersey 25': 'DotGothic16',
      'Pixelify Sans': 'DotGothic16',
      'Press Start 2P': 'DotGothic16',
      VT323: 'DotGothic16',
      // other CJK languages' siblings
      'Noto Sans SC': 'Noto Sans JP',
      'Noto Sans TC': 'Noto Sans JP',
      'Noto Sans KR': 'Noto Sans JP',
      'Noto Serif SC': 'Noto Serif JP',
      'Noto Serif TC': 'Noto Serif JP',
      'Noto Serif KR': 'Noto Serif JP',
      'IBM Plex Sans KR': 'IBM Plex Sans JP',
      'Nanum Gothic Coding': 'Noto Sans JP',
      // LXGW WenKai is drawn from Klee One
      'LXGW WenKai TC': 'Klee One',
      Iansui: 'Klee One',
    },
  },
  ko: {
    needs: 'korean',
    byCategory: {
      sans: 'Noto Sans KR',
      serif: 'Noto Serif KR',
      display: 'Black Han Sans',
      handwriting: 'Nanum Pen Script',
      mono: 'Nanum Gothic Coding',
    },
    byFamily: {
      // heavy single-weight faces: a heavy Korean face, condensed ones a condensed one
      'Archivo Black': 'Black Han Sans',
      'Russo One': 'Black Han Sans',
      'Dela Gothic One': 'Black Han Sans',
      Anton: 'Do Hyeon',
      'Bebas Neue': 'Do Hyeon',
      'ZCOOL QingKe HuangYou': 'Do Hyeon',
      'WDXL Lubrifont SC': 'Do Hyeon',
      'WDXL Lubrifont TC': 'Do Hyeon',
      // rounded faces: playful ones Jua, quiet ones Gowun Dodum
      'Mochiy Pop One': 'Jua',
      'Hachi Maru Pop': 'Jua',
      'ZCOOL KuaiLe': 'Jua',
      Fredoka: 'Jua',
      'Baloo 2': 'Jua',
      Grandstander: 'Jua',
      Huninn: 'Gowun Dodum',
      'Chiron GoRound TC': 'Gowun Dodum',
      'Zen Maru Gothic': 'Gowun Dodum',
      'M PLUS Rounded 1c': 'Gowun Dodum',
      'Kosugi Maru': 'Gowun Dodum',
      Comfortaa: 'Gowun Dodum',
      Nunito: 'Gowun Dodum',
      // light or geometric display faces read best as the sans
      'Funnel Display': 'Noto Sans KR',
      MuseoModerno: 'Noto Sans KR',
      Gabarito: 'Noto Sans KR',
      Tektur: 'Noto Sans KR',
      Oxanium: 'Noto Sans KR',
      'Poiret One': 'Noto Sans KR',
      'Nixie One': 'Noto Sans KR',
      'Big Shoulders': 'Noto Sans KR',
      // display faces with serifs
      'Yeseva One': 'Noto Serif KR',
      'Cinzel Decorative': 'Noto Serif KR',
      Limelight: 'Noto Serif KR',
      'Abril Fatface': 'Noto Serif KR',
      Forum: 'Noto Serif KR',
      Chonburi: 'Noto Serif KR',
      'ZCOOL XiaoWei': 'Noto Serif KR',
      // brush faces
      'Ma Shan Zheng': 'Nanum Brush Script',
      'Zhi Mang Xing': 'Nanum Brush Script',
      'Long Cang': 'Nanum Brush Script',
      'Liu Jian Mao Cao': 'Nanum Brush Script',
      'Caveat Brush': 'Nanum Brush Script',
      'Yuji Syuku': 'Nanum Brush Script',
      // other CJK languages' siblings
      'Noto Sans SC': 'Noto Sans KR',
      'Noto Sans TC': 'Noto Sans KR',
      'Noto Sans JP': 'Noto Sans KR',
      'Noto Serif SC': 'Noto Serif KR',
      'Noto Serif TC': 'Noto Serif KR',
      'Noto Serif JP': 'Noto Serif KR',
      'IBM Plex Sans JP': 'IBM Plex Sans KR',
    },
  },
  latin: {
    needs: 'latin',
    byCategory: {
      sans: 'Source Sans 3',
      serif: 'Source Serif 4',
      display: 'Archivo Black',
      handwriting: 'Caveat',
      mono: 'IBM Plex Mono',
    },
    byFamily: {
      'IBM Plex Sans JP': 'IBM Plex Sans',
      'IBM Plex Sans KR': 'IBM Plex Sans',
      'Black Han Sans': 'Archivo Black',
      'ZCOOL QingKe HuangYou': 'Oswald',
      'Do Hyeon': 'Oswald',
      'Zen Maru Gothic': 'Nunito',
      'M PLUS Rounded 1c': 'Nunito',
      'Kosugi Maru': 'Nunito',
      Jua: 'Nunito',
      Huninn: 'Nunito',
      'Chiron GoRound TC': 'Nunito',
      'Mochiy Pop One': 'Nunito',
      'ZCOOL KuaiLe': 'Nunito',
      'Gowun Dodum': 'Nunito',
      'Ma Shan Zheng': 'Caveat Brush',
      'Nanum Brush Script': 'Caveat Brush',
      'Fusion Pixel 12px': 'Pixelify Sans',
    },
  },
}

/** Languages written in Latin letters; they share the Latin table. */
export const LATIN_LANGS = ['en', 'fr', 'es']
const tableFor = (lang) => FONT_MAP[LATIN_LANGS.includes(lang) ? 'latin' : lang]
const CJK_TAGS = [
  'chinese-simplified',
  'chinese-traditional',
  'chinese-hongkong',
  'japanese',
  'korean',
]
// letters beyond Google Fonts' `latin` subset (which has œ, Œ and ı)
const LATIN_EXT = /[Ā-İĲ-őŔ-ɏḀ-ỿ]/u

/**
 * Whether `family` cannot draw `text` in `lang`: it lacks the language's script
 * (Simplified or Traditional Chinese, Japanese, Korean, Latin with Latin Extended where
 * needed), or, for English, French and Spanish, it is a family made for Chinese, Japanese or Korean (unless the
 * translation keeps CJK characters, such as a brand name). Other scripts kept from the
 * source draw in the script fallbacks (docs/spec/fonts.md, Script fallback). zh-TW text
 * without Chinese characters needs only a family that draws it. `families` is the fonts
 * manifest's `families`.
 */
export function needsFont(family, text, lang, families) {
  const meta = families[family]
  if (!meta) return true
  const subsets = new Set(meta.subsets)
  // zh-TW text without Chinese characters (a name in Latin letters) has nothing
  // Traditional to draw: the zh family, whose fit zh checked, stays if it draws it
  if (lang === 'zh-TW' && !HAN.test(text)) return !coversText(subsets, text)
  const table = tableFor(lang)
  if (!subsets.has(table.needs)) return true
  if (table === FONT_MAP.latin) {
    // a CJK family keeps text that still holds CJK characters (a brand kept as it is)
    if (CJK_TAGS.some((tag) => subsets.has(tag)) && !CJK.test(text)) return true
    if (LATIN_EXT.test(text) && !subsets.has('latin-ext')) return true
  }
  return false
}

/** The family that replaces `family` for text in `lang`. */
export function mapFont(family, lang, families) {
  const table = tableFor(lang)
  return (
    table.byFamily[family] ?? table.byCategory[families[family]?.category] ?? table.byCategory.sans
  )
}
