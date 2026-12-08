// SPDX-License-Identifier: Apache-2.0
// The shared colour picker's own strings (docs/spec/architecture.md, Colour picker core), every
// language in one small table so a colour field needs none from its editor: the palette's
// section titles and More Colors are Sheets' translations, the colour square's the SVG
// editor's.
import type { Lang } from '@gladoffice/i18n'
import { uiLang } from '@gladoffice/i18n/lazy-strings'

interface ColorPickerLabels {
  themeColors: string
  standardColors: string
  moreColors: string
  /** the colour square's name */
  color: string
  /** the colour square's value: {s} and {v} are percentages */
  colorValue: string
  hue: string
  hex: string
}

const LABELS: Record<Lang, ColorPickerLabels> = {
  zh: {
    themeColors: '主题颜色',
    standardColors: '标准色',
    moreColors: '其他颜色…',
    color: '颜色',
    colorValue: '饱和度{s}%，亮度{v}%',
    hue: '色相',
    hex: '十六进制',
  },
  'zh-TW': {
    themeColors: '佈景主題色彩',
    standardColors: '標準色',
    moreColors: '其他顏色…',
    color: '顏色',
    colorValue: '飽和度{s}%，亮度{v}%',
    hue: '色相',
    hex: '十六進位制',
  },
  en: {
    themeColors: 'Theme Colors',
    standardColors: 'Standard Colors',
    moreColors: 'More Colors…',
    color: 'Color',
    colorValue: 'Saturation {s}%, brightness {v}%',
    hue: 'Hue',
    hex: 'Hex',
  },
  ja: {
    themeColors: 'テーマの色',
    standardColors: '標準の色',
    moreColors: 'その他の色…',
    color: '色',
    colorValue: '彩度{s}%、明度{v}%',
    hue: '色相',
    hex: 'HEX',
  },
  ko: {
    themeColors: '테마 색',
    standardColors: '표준 색',
    moreColors: '다른 색…',
    color: '색상',
    colorValue: '채도 {s}%, 명도 {v}%',
    hue: '색조',
    hex: 'Hex',
  },
  fr: {
    themeColors: 'Couleurs du thème',
    standardColors: 'Couleurs standard',
    moreColors: 'Autres couleurs…',
    color: 'Couleur',
    colorValue: 'Saturation {s} %, luminosité {v} %',
    hue: 'Teinte',
    hex: 'Hex',
  },
  de: {
    themeColors: 'Designfarben',
    standardColors: 'Standardfarben',
    moreColors: 'Weitere Farben…',
    color: 'Farbe',
    colorValue: 'Sättigung {s} %, Helligkeit {v} %',
    hue: 'Farbton',
    hex: 'Hex',
  },
  es: {
    themeColors: 'Colores del tema',
    standardColors: 'Colores estándar',
    moreColors: 'Más colores…',
    color: 'Color',
    colorValue: 'Saturación {s} %, brillo {v} %',
    hue: 'Tono',
    hex: 'Hex',
  },
  pt: {
    themeColors: 'Cores do Tema',
    standardColors: 'Cores Padrão',
    moreColors: 'Mais Cores…',
    color: 'Cor',
    colorValue: 'Saturação {s}%, brilho {v}%',
    hue: 'Matiz',
    hex: 'Hex',
  },
  it: {
    themeColors: 'Colori tema',
    standardColors: 'Colori standard',
    moreColors: 'Altri colori…',
    color: 'Colore',
    colorValue: 'Saturazione {s}%, luminosità {v}%',
    hue: 'Tonalità',
    hex: 'Hex',
  },
  ru: {
    themeColors: 'Цвета темы',
    standardColors: 'Стандартные цвета',
    moreColors: 'Другие цвета…',
    color: 'Цвет',
    colorValue: 'Насыщенность {s}%, яркость {v}%',
    hue: 'Тон',
    hex: 'HEX',
  },
  ar: {
    themeColors: 'ألوان النسق',
    standardColors: 'الألوان القياسية',
    moreColors: 'ألوان إضافية…',
    color: 'اللون',
    colorValue: 'التشبع {s}%، السطوع {v}%',
    hue: 'درجة اللون',
    hex: 'Hex',
  },
  he: {
    themeColors: 'צבעי ערכת נושא',
    standardColors: 'צבעים רגילים',
    moreColors: 'צבעים נוספים…',
    color: 'צבע',
    colorValue: 'רוויה {s}%, בהירות {v}%',
    hue: 'גוון',
    hex: 'Hex',
  },
  hi: {
    themeColors: 'थीम रंग',
    standardColors: 'मानक रंग',
    moreColors: 'अधिक रंग…',
    color: 'रंग',
    colorValue: 'संतृप्ति {s}%, चमक {v}%',
    hue: 'ह्यू',
    hex: 'हेक्स',
  },
  th: {
    themeColors: 'สีของธีม',
    standardColors: 'สีมาตรฐาน',
    moreColors: 'สีเพิ่มเติม…',
    color: 'สี',
    colorValue: 'ความอิ่มตัว {s}% ความสว่าง {v}%',
    hue: 'เฉดสี',
    hex: 'Hex',
  },
  vi: {
    themeColors: 'Màu chủ đề',
    standardColors: 'Màu chuẩn',
    moreColors: 'Màu khác…',
    color: 'Màu sắc',
    colorValue: 'Độ bão hòa {s}%, độ sáng {v}%',
    hue: 'Sắc độ',
    hex: 'Hex',
  },
  id: {
    themeColors: 'Warna Tema',
    standardColors: 'Warna Standar',
    moreColors: 'Warna Lainnya…',
    color: 'Warna',
    colorValue: 'Saturasi {s}%, kecerahan {v}%',
    hue: 'Rona',
    hex: 'Hex',
  },
  ms: {
    themeColors: 'Warna Tema',
    standardColors: 'Warna Piawai',
    moreColors: 'Lagi Warna…',
    color: 'Warna',
    colorValue: 'Ketepuan {s}%, kecerahan {v}%',
    hue: 'Rona',
    hex: 'Hex',
  },
  nl: {
    themeColors: 'Themakleuren',
    standardColors: 'Standaardkleuren',
    moreColors: 'Meer kleuren…',
    color: 'Kleur',
    colorValue: 'Verzadiging {s}%, helderheid {v}%',
    hue: 'Tint',
    hex: 'Hex',
  },
  pl: {
    themeColors: 'Kolory motywu',
    standardColors: 'Kolory standardowe',
    moreColors: 'Więcej kolorów…',
    color: 'Kolor',
    colorValue: 'Nasycenie {s}%, jasność {v}%',
    hue: 'Odcień',
    hex: 'Hex',
  },
  cs: {
    themeColors: 'Barvy motivu',
    standardColors: 'Standardní barvy',
    moreColors: 'Další barvy…',
    color: 'Barva',
    colorValue: 'Sytost {s} %, jas {v} %',
    hue: 'Odstín',
    hex: 'Hex',
  },
}

/** the labels in the page's language, which the shell keeps on `<html lang>` */
export function colorPickerLabels(): ColorPickerLabels {
  return LABELS[uiLang(document.documentElement.lang || 'en')] ?? LABELS.en
}
