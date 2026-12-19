// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
/**
 * Curated style classification for CJK families. Western categories (serif/sans)
 * do not tell a CJK user what they need: the Song/Mincho, Hei/Gothic, Kai, rounded and
 * calligraphy taxonomy is the one people actually use.
 */

export type CjkStyle = 'song' | 'fangsong' | 'hei' | 'kai' | 'round' | 'calligraphy' | 'decorative'

/** English labels (natural i18n keys, translated at render time) */
export const CJK_STYLE_LABELS: Record<CjkStyle, string> = {
  song: 'Song / Mincho',
  fangsong: 'Fangsong',
  hei: 'Hei / Gothic',
  kai: 'Kai / Regular script',
  round: 'Rounded',
  calligraphy: 'Calligraphy',
  decorative: 'Decorative',
}

/** family name → style; families absent from this map fall back to category */
const CJK_STYLES: Record<string, CjkStyle> = {
  // ── Song / Ming / Mincho / Myeongjo (serif tradition)
  'Noto Serif SC': 'song',
  'Noto Serif TC': 'song',
  'Noto Serif HK': 'song',
  'Noto Serif JP': 'song',
  'Noto Serif KR': 'song',
  'Shippori Mincho': 'song',
  'Shippori Mincho B1': 'song',
  'Sawarabi Mincho': 'song',
  'Zen Old Mincho': 'song',
  'Zen Antique': 'song',
  'Zen Antique Soft': 'song',
  'BIZ UDMincho': 'song',
  'BIZ UDPMincho': 'song',
  'Hina Mincho': 'song',
  'Kaisei Tokumin': 'song',
  'Kaisei Opti': 'song',
  'Kaisei Decol': 'song',
  'Kaisei HarunoUmi': 'song',
  'Song Myung': 'song',
  'Gowun Batang': 'song',
  'Nanum Myeongjo': 'song',
  Hahmlet: 'song',
  'ZCOOL XiaoWei': 'song',

  // ── Fangsong
  'Zhuque Fangsong': 'fangsong',

  // ── Hei / Gothic (sans tradition)
  'Noto Sans SC': 'hei',
  'Noto Sans TC': 'hei',
  'Noto Sans HK': 'hei',
  'Noto Sans JP': 'hei',
  'Noto Sans KR': 'hei',
  'M PLUS 1': 'hei',
  'M PLUS 2': 'hei',
  'M PLUS 1p': 'hei',
  'M PLUS 1 Code': 'hei',
  'Zen Kaku Gothic New': 'hei',
  'Zen Kaku Gothic Antique': 'hei',
  'Sawarabi Gothic': 'hei',
  Kosugi: 'hei',
  'BIZ UDGothic': 'hei',
  'BIZ UDPGothic': 'hei',
  'IBM Plex Sans JP': 'hei',
  Murecho: 'hei',
  'Nanum Gothic': 'hei',
  'Gothic A1': 'hei',
  'IBM Plex Sans KR': 'hei',
  'Gowun Dodum': 'hei',
  'GladOffice Joy Sans': 'hei',

  // ── Kai / regular script
  'Klee One': 'kai',
  'Yuji Syuku': 'kai',
  'LXGW WenKai TC': 'kai',
  'GladOffice WenKai GB': 'kai',
  'LXGW WenKai Mono TC': 'kai',
  'Cactus Classical Serif': 'kai',

  // ── Rounded
  'M PLUS Rounded 1c': 'round',
  'Kosugi Maru': 'round',
  'Zen Maru Gothic': 'round',
  Jua: 'round',
  'Mochiy Pop One': 'round',
  'Mochiy Pop P One': 'round',
  'Hachi Maru Pop': 'round',
  'Kiwi Maru': 'round',
  'Resource Han Rounded CN': 'round',

  // ── Calligraphy / handwriting / brush
  'Ma Shan Zheng': 'calligraphy',
  'Xiaolai SC': 'calligraphy',
  'Xiaolai Mono SC': 'calligraphy',
  'Zhi Mang Xing': 'calligraphy',
  'Liu Jian Mao Cao': 'calligraphy',
  'Long Cang': 'calligraphy',
  'Yuji Boku': 'calligraphy',
  'Yuji Mai': 'calligraphy',
  Yomogi: 'calligraphy',
  'Zen Kurenaido': 'calligraphy',
  'Yusei Magic': 'calligraphy',
  'Nanum Pen Script': 'calligraphy',
  'Nanum Brush Script': 'calligraphy',
  'East Sea Dokdo': 'calligraphy',
  Gaegu: 'calligraphy',
  'Hi Melody': 'calligraphy',
  'Poor Story': 'calligraphy',
  'Gamja Flower': 'calligraphy',
  'Cute Font': 'calligraphy',
  Dongle: 'calligraphy',

  // ── Decorative / display
  'ZCOOL KuaiLe': 'decorative',
  'ZCOOL QingKe HuangYou': 'decorative',
  DotGothic16: 'decorative',
  'Fusion Pixel 12px': 'decorative',
  'Rampart One': 'decorative',
  'Reggae One': 'decorative',
  Stick: 'decorative',
  'Train One': 'decorative',
  'Dela Gothic One': 'decorative',
  'RocknRoll One': 'decorative',
  'Potta One': 'decorative',
  'Black Han Sans': 'decorative',
  'Do Hyeon': 'decorative',
  'Black And White Picture': 'decorative',
  Sunflower: 'decorative',
  'Single Day': 'decorative',
  Diphylleia: 'decorative',
}

export function cjkStyleOf(family: string): CjkStyle | undefined {
  return CJK_STYLES[family]
}
