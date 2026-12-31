// SPDX-License-Identifier: Apache-2.0
// The shared colour picker's own strings (docs/spec/architecture.md, Colour picker core), every
// language in one small table so a colour field needs none from its editor: the palette's
// section titles and More Colors are Sheets' translations, the colour square's the SVG
// editor's.
import type { Lang } from '@gladoffice/i18n'
import { uiLang } from '@gladoffice/i18n/lazy-strings'
import { STANDARD_COLORS, THEME_COLORS } from './color-palette'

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
  /** the names of `THEME_COLORS`, then of `STANDARD_COLORS`, in their order; the same words as
   *  Docs' ribbon palette, whose dictionary loads with its ribbon */
  swatches: string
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
    swatches:
      '白色|黑色|浅灰|深蓝灰|蓝色|橙色|绿色|天蓝色|紫色|浅绿色|深红|红色|橙色|黄色|浅绿|绿色|浅蓝|蓝色|深蓝|紫色',
  },
  'zh-TW': {
    themeColors: '佈景主題色彩',
    standardColors: '標準色',
    moreColors: '其他顏色…',
    color: '顏色',
    colorValue: '飽和度{s}%，亮度{v}%',
    hue: '色相',
    hex: '十六進位制',
    swatches:
      '白色|黑色|淺灰|深藍灰|藍色|橙色|綠色|天藍色|紫色|淺綠色|深紅|紅色|橙色|黃色|淺綠|綠色|淺藍|藍色|深藍|紫色',
  },
  en: {
    themeColors: 'Theme Colors',
    standardColors: 'Standard Colors',
    moreColors: 'More Colors…',
    color: 'Color',
    colorValue: 'Saturation {s}%, brightness {v}%',
    hue: 'Hue',
    hex: 'Hex',
    swatches:
      'White|Black|Light Gray|Dark Blue-Gray|Blue|Orange|Green|Sky Blue|Purple|Light Green|Dark Red|Red|Orange|Yellow|Light Green|Green|Light Blue|Blue|Dark Blue|Purple',
  },
  ja: {
    themeColors: 'テーマの色',
    standardColors: '標準の色',
    moreColors: 'その他の色…',
    color: '色',
    colorValue: '彩度{s}%、明度{v}%',
    hue: '色相',
    hex: 'HEX',
    swatches:
      '白|黒|薄い灰色|濃い青灰色|青|オレンジ|緑|空色|紫|明るい緑|濃い赤|赤|オレンジ|黄|薄い緑|緑|薄い青|青|濃い青|紫',
  },
  ko: {
    themeColors: '테마 색',
    standardColors: '표준 색',
    moreColors: '다른 색…',
    color: '색상',
    colorValue: '채도 {s}%, 명도 {v}%',
    hue: '색조',
    hex: 'Hex',
    swatches:
      '흰색|검정|밝은 회색|진한 청회색|파랑|주황|녹색|하늘색|보라|연두색|진한 빨강|빨강|주황|노랑|연한 녹색|녹색|연한 파랑|파랑|진한 파랑|보라',
  },
  fr: {
    themeColors: 'Couleurs du thème',
    standardColors: 'Couleurs standard',
    moreColors: 'Autres couleurs…',
    color: 'Couleur',
    colorValue: 'Saturation {s} %, luminosité {v} %',
    hue: 'Teinte',
    hex: 'Hex',
    swatches:
      'Blanc|Noir|Gris clair|Bleu-gris foncé|Bleu|Orange|Vert|Bleu ciel|Violet|Vert tendre|Rouge foncé|Rouge|Orange|Jaune|Vert clair|Vert|Bleu clair|Bleu|Bleu foncé|Violet',
  },
  de: {
    themeColors: 'Designfarben',
    standardColors: 'Standardfarben',
    moreColors: 'Weitere Farben…',
    color: 'Farbe',
    colorValue: 'Sättigung {s} %, Helligkeit {v} %',
    hue: 'Farbton',
    hex: 'Hex',
    swatches:
      'Weiß|Schwarz|Hellgrau|Dunkles Blaugrau|Blau|Orange|Grün|Himmelblau|Lila|Hellgrün|Dunkelrot|Rot|Orange|Gelb|Hellgrün|Grün|Hellblau|Blau|Dunkelblau|Lila',
  },
  es: {
    themeColors: 'Colores del tema',
    standardColors: 'Colores estándar',
    moreColors: 'Más colores…',
    color: 'Color',
    colorValue: 'Saturación {s} %, brillo {v} %',
    hue: 'Tono',
    hex: 'Hex',
    swatches:
      'Blanco|Negro|Gris claro|Gris azulado oscuro|Azul|Naranja|Verde|Azul cielo|Morado|Verde suave|Rojo oscuro|Rojo|Naranja|Amarillo|Verde claro|Verde|Azul claro|Azul|Azul oscuro|Morado',
  },
  pt: {
    themeColors: 'Cores do Tema',
    standardColors: 'Cores Padrão',
    moreColors: 'Mais Cores…',
    color: 'Cor',
    colorValue: 'Saturação {s}%, brilho {v}%',
    hue: 'Matiz',
    hex: 'Hex',
    swatches:
      'Branco|Preto|Cinza-Claro|Azul-Acinzentado Escuro|Azul|Laranja|Verde|Azul-Céu|Roxo|Verde-Claro|Vermelho-Escuro|Vermelho|Laranja|Amarelo|Verde-Claro|Verde|Azul-Claro|Azul|Azul-Escuro|Roxo',
  },
  it: {
    themeColors: 'Colori tema',
    standardColors: 'Colori standard',
    moreColors: 'Altri colori…',
    color: 'Colore',
    colorValue: 'Saturazione {s}%, luminosità {v}%',
    hue: 'Tonalità',
    hex: 'Hex',
    swatches:
      'Bianco|Nero|Grigio chiaro|Grigio-blu scuro|Blu|Arancione|Verde|Azzurro cielo|Viola|Verde chiaro|Rosso scuro|Rosso|Arancione|Giallo|Verde chiaro|Verde|Azzurro|Blu|Blu scuro|Viola',
  },
  ru: {
    themeColors: 'Цвета темы',
    standardColors: 'Стандартные цвета',
    moreColors: 'Другие цвета…',
    color: 'Цвет',
    colorValue: 'Насыщенность {s}%, яркость {v}%',
    hue: 'Тон',
    hex: 'HEX',
    swatches:
      'Белый|Чёрный|Светло-серый|Тёмный сине-серый|Синий|Оранжевый|Зелёный|Небесно-голубой|Фиолетовый|Салатовый|Тёмно-красный|Красный|Оранжевый|Жёлтый|Светло-зелёный|Зелёный|Светло-синий|Синий|Тёмно-синий|Фиолетовый',
  },
  ar: {
    themeColors: 'ألوان النسق',
    standardColors: 'الألوان القياسية',
    moreColors: 'ألوان إضافية…',
    color: 'اللون',
    colorValue: 'التشبع {s}%، السطوع {v}%',
    hue: 'درجة اللون',
    hex: 'Hex',
    swatches:
      'أبيض|أسود|رمادي فاتح|رمادي مزرق داكن|أزرق|برتقالي|أخضر|أزرق سماوي|أرجواني|أخضر باهت|أحمر داكن|أحمر|برتقالي|أصفر|أخضر فاتح|أخضر|أزرق فاتح|أزرق|أزرق داكن|أرجواني',
  },
  he: {
    themeColors: 'צבעי ערכת נושא',
    standardColors: 'צבעים רגילים',
    moreColors: 'צבעים נוספים…',
    color: 'צבע',
    colorValue: 'רוויה {s}%, בהירות {v}%',
    hue: 'גוון',
    hex: 'Hex',
    swatches:
      'לבן|שחור|אפור בהיר|כחול-אפור כהה|כחול|כתום|ירוק|תכלת שמיים|סגול|ירוק בהיר|אדום כהה|אדום|כתום|צהוב|ירוק בהיר|ירוק|כחול בהיר|כחול|כחול כהה|סגול',
  },
  hi: {
    themeColors: 'थीम रंग',
    standardColors: 'मानक रंग',
    moreColors: 'अधिक रंग…',
    color: 'रंग',
    colorValue: 'संतृप्ति {s}%, चमक {v}%',
    hue: 'ह्यू',
    hex: 'हेक्स',
    swatches:
      'सफ़ेद|काला|हल्का धूसर|गहरा नीला-धूसर|नीला|नारंगी|हरा|आसमानी नीला|बैंगनी|हल्का हरा|गहरा लाल|लाल|नारंगी|पीला|हल्का हरा|हरा|हल्का नीला|नीला|गहरा नीला|बैंगनी',
  },
  th: {
    themeColors: 'สีของธีม',
    standardColors: 'สีมาตรฐาน',
    moreColors: 'สีเพิ่มเติม…',
    color: 'สี',
    colorValue: 'ความอิ่มตัว {s}% ความสว่าง {v}%',
    hue: 'เฉดสี',
    hex: 'Hex',
    swatches:
      'ขาว|ดำ|เทาอ่อน|เทาน้ำเงินเข้ม|น้ำเงิน|ส้ม|เขียว|ฟ้า|ม่วง|เขียวใบไม้อ่อน|แดงเข้ม|แดง|ส้ม|เหลือง|เขียวอ่อน|เขียว|น้ำเงินอ่อน|น้ำเงิน|น้ำเงินเข้ม|ม่วง',
  },
  vi: {
    themeColors: 'Màu chủ đề',
    standardColors: 'Màu chuẩn',
    moreColors: 'Màu khác…',
    color: 'Màu sắc',
    colorValue: 'Độ bão hòa {s}%, độ sáng {v}%',
    hue: 'Sắc độ',
    hex: 'Hex',
    swatches:
      'Trắng|Đen|Xám nhạt|Xanh xám đậm|Xanh dương|Cam|Xanh lá|Xanh da trời|Tím|Xanh lá nhạt|Đỏ đậm|Đỏ|Cam|Vàng|Xanh lá nhạt|Xanh lá|Xanh lam nhạt|Xanh dương|Xanh lam đậm|Tím',
  },
  id: {
    themeColors: 'Warna Tema',
    standardColors: 'Warna Standar',
    moreColors: 'Warna Lainnya…',
    color: 'Warna',
    colorValue: 'Saturasi {s}%, kecerahan {v}%',
    hue: 'Rona',
    hex: 'Hex',
    swatches:
      'Putih|Hitam|Abu-abu Muda|Biru Keabu-abuan Tua|Biru|Oranye|Hijau|Biru Langit|Ungu|Hijau Pupus|Merah Tua|Merah|Oranye|Kuning|Hijau Muda|Hijau|Biru Muda|Biru|Biru Tua|Ungu',
  },
  ms: {
    themeColors: 'Warna Tema',
    standardColors: 'Warna Piawai',
    moreColors: 'Lagi Warna…',
    color: 'Warna',
    colorValue: 'Ketepuan {s}%, kecerahan {v}%',
    hue: 'Rona',
    hex: 'Hex',
    swatches:
      'Putih|Hitam|Kelabu Muda|Biru Kelabu Tua|Biru|Jingga|Hijau|Biru Langit|Ungu|Hijau Muda|Merah Tua|Merah|Jingga|Kuning|Hijau Muda|Hijau|Biru Muda|Biru|Biru Tua|Ungu',
  },
  nl: {
    themeColors: 'Themakleuren',
    standardColors: 'Standaardkleuren',
    moreColors: 'Meer kleuren…',
    color: 'Kleur',
    colorValue: 'Verzadiging {s}%, helderheid {v}%',
    hue: 'Tint',
    hex: 'Hex',
    swatches:
      'Wit|Zwart|Lichtgrijs|Donker blauwgrijs|Blauw|Oranje|Groen|Hemelsblauw|Paars|Lichtgroen|Donkerrood|Rood|Oranje|Geel|Lichtgroen|Groen|Lichtblauw|Blauw|Donkerblauw|Paars',
  },
  pl: {
    themeColors: 'Kolory motywu',
    standardColors: 'Kolory standardowe',
    moreColors: 'Więcej kolorów…',
    color: 'Kolor',
    colorValue: 'Nasycenie {s}%, jasność {v}%',
    hue: 'Odcień',
    hex: 'Hex',
    swatches:
      'Biały|Czarny|Jasnoszary|Ciemny niebieskoszary|Niebieski|Pomarańczowy|Zielony|Błękitny|Fioletowy|Jasnozielony|Ciemnoczerwony|Czerwony|Pomarańczowy|Żółty|Jasnozielony|Zielony|Jasnoniebieski|Niebieski|Ciemnoniebieski|Fioletowy',
  },
  cs: {
    themeColors: 'Barvy motivu',
    standardColors: 'Standardní barvy',
    moreColors: 'Další barvy…',
    color: 'Barva',
    colorValue: 'Sytost {s} %, jas {v} %',
    hue: 'Odstín',
    hex: 'Hex',
    swatches:
      'Bílá|Černá|Světle šedá|Tmavá modrošedá|Modrá|Oranžová|Zelená|Blankytně modrá|Fialová|Světle zelená|Tmavě červená|Červená|Oranžová|Žlutá|Světle zelená|Zelená|Světle modrá|Modrá|Tmavě modrá|Fialová',
  },
}

/** the labels in the page's language, which the shell keeps on `<html lang>` */
export function colorPickerLabels(): ColorPickerLabels {
  return LABELS[uiLang(document.documentElement.lang || 'en')] ?? LABELS.en
}

/** the Office swatches' names in the page's language, by hex */
export function swatchNames(): Readonly<Record<string, string>> {
  const names = colorPickerLabels().swatches.split('|')
  return Object.fromEntries([...THEME_COLORS, ...STANDARD_COLORS].map((c, i) => [c.hex, names[i]!]))
}
