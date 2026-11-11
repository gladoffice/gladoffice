// SPDX-License-Identifier: Apache-2.0
/**
 * Unicode blocks, compact (docs/spec/viewers.md, Font › Glyphs): each line is the first
 * and last code point in hex, the block's name and, after `|`, the script it belongs to
 * (none for punctuation, symbols and other shared characters). The names are Unicode's
 * own and stay in English. Code points in no listed block go to "Other".
 */
const TABLE = `0 7F Basic Latin|Latin
80 FF Latin-1 Supplement|Latin
100 17F Latin Extended-A|Latin
180 24F Latin Extended-B|Latin
250 2AF IPA Extensions|Latin
2B0 2FF Spacing Modifier Letters
300 36F Combining Diacritical Marks
370 3FF Greek and Coptic|Greek
400 4FF Cyrillic|Cyrillic
500 52F Cyrillic Supplement|Cyrillic
530 58F Armenian|Armenian
590 5FF Hebrew|Hebrew
600 6FF Arabic|Arabic
700 74F Syriac|Syriac
750 77F Arabic Supplement|Arabic
780 7BF Thaana|Thaana
7C0 7FF NKo|NKo
800 83F Samaritan|Samaritan
840 85F Mandaic|Mandaic
860 86F Syriac Supplement|Syriac
870 89F Arabic Extended-B|Arabic
8A0 8FF Arabic Extended-A|Arabic
900 97F Devanagari|Devanagari
980 9FF Bengali|Bengali
A00 A7F Gurmukhi|Gurmukhi
A80 AFF Gujarati|Gujarati
B00 B7F Oriya|Oriya
B80 BFF Tamil|Tamil
C00 C7F Telugu|Telugu
C80 CFF Kannada|Kannada
D00 D7F Malayalam|Malayalam
D80 DFF Sinhala|Sinhala
E00 E7F Thai|Thai
E80 EFF Lao|Lao
F00 FFF Tibetan|Tibetan
1000 109F Myanmar|Myanmar
10A0 10FF Georgian|Georgian
1100 11FF Hangul Jamo|Hangul
1200 137F Ethiopic|Ethiopic
1380 139F Ethiopic Supplement|Ethiopic
13A0 13FF Cherokee|Cherokee
1400 167F Unified Canadian Aboriginal Syllabics|Canadian Aboriginal
1680 169F Ogham|Ogham
16A0 16FF Runic|Runic
1700 171F Tagalog|Tagalog
1720 173F Hanunoo|Hanunoo
1740 175F Buhid|Buhid
1760 177F Tagbanwa|Tagbanwa
1780 17FF Khmer|Khmer
1800 18AF Mongolian|Mongolian
18B0 18FF Unified Canadian Aboriginal Syllabics Extended|Canadian Aboriginal
1900 194F Limbu|Limbu
1950 197F Tai Le|Tai Le
1980 19DF New Tai Lue|New Tai Lue
19E0 19FF Khmer Symbols|Khmer
1A00 1A1F Buginese|Buginese
1A20 1AAF Tai Tham|Tai Tham
1AB0 1AFF Combining Diacritical Marks Extended
1B00 1B7F Balinese|Balinese
1B80 1BBF Sundanese|Sundanese
1BC0 1BFF Batak|Batak
1C00 1C4F Lepcha|Lepcha
1C50 1C7F Ol Chiki|Ol Chiki
1C80 1C8F Cyrillic Extended-C|Cyrillic
1C90 1CBF Georgian Extended|Georgian
1CC0 1CCF Sundanese Supplement|Sundanese
1CD0 1CFF Vedic Extensions
1D00 1D7F Phonetic Extensions|Latin
1D80 1DBF Phonetic Extensions Supplement|Latin
1DC0 1DFF Combining Diacritical Marks Supplement
1E00 1EFF Latin Extended Additional|Latin
1F00 1FFF Greek Extended|Greek
2000 206F General Punctuation
2070 209F Superscripts and Subscripts
20A0 20CF Currency Symbols
20D0 20FF Combining Diacritical Marks for Symbols
2100 214F Letterlike Symbols
2150 218F Number Forms
2190 21FF Arrows
2200 22FF Mathematical Operators
2300 23FF Miscellaneous Technical
2400 243F Control Pictures
2440 245F Optical Character Recognition
2460 24FF Enclosed Alphanumerics
2500 257F Box Drawing
2580 259F Block Elements
25A0 25FF Geometric Shapes
2600 26FF Miscellaneous Symbols
2700 27BF Dingbats
27C0 27EF Miscellaneous Mathematical Symbols-A
27F0 27FF Supplemental Arrows-A
2800 28FF Braille Patterns|Braille
2900 297F Supplemental Arrows-B
2980 29FF Miscellaneous Mathematical Symbols-B
2A00 2AFF Supplemental Mathematical Operators
2B00 2BFF Miscellaneous Symbols and Arrows
2C00 2C5F Glagolitic|Glagolitic
2C60 2C7F Latin Extended-C|Latin
2C80 2CFF Coptic|Coptic
2D00 2D2F Georgian Supplement|Georgian
2D30 2D7F Tifinagh|Tifinagh
2D80 2DDF Ethiopic Extended|Ethiopic
2DE0 2DFF Cyrillic Extended-A|Cyrillic
2E00 2E7F Supplemental Punctuation
2E80 2EFF CJK Radicals Supplement|Han
2F00 2FDF Kangxi Radicals|Han
2FF0 2FFF Ideographic Description Characters
3000 303F CJK Symbols and Punctuation
3040 309F Hiragana|Hiragana
30A0 30FF Katakana|Katakana
3100 312F Bopomofo|Bopomofo
3130 318F Hangul Compatibility Jamo|Hangul
3190 319F Kanbun
31A0 31BF Bopomofo Extended|Bopomofo
31C0 31EF CJK Strokes
31F0 31FF Katakana Phonetic Extensions|Katakana
3200 32FF Enclosed CJK Letters and Months
3300 33FF CJK Compatibility
3400 4DBF CJK Unified Ideographs Extension A|Han
4DC0 4DFF Yijing Hexagram Symbols
4E00 9FFF CJK Unified Ideographs|Han
A000 A48F Yi Syllables|Yi
A490 A4CF Yi Radicals|Yi
A4D0 A4FF Lisu|Lisu
A500 A63F Vai|Vai
A640 A69F Cyrillic Extended-B|Cyrillic
A6A0 A6FF Bamum|Bamum
A700 A71F Modifier Tone Letters
A720 A7FF Latin Extended-D|Latin
A800 A82F Syloti Nagri|Syloti Nagri
A830 A83F Common Indic Number Forms
A840 A87F Phags-pa|Phags-pa
A880 A8DF Saurashtra|Saurashtra
A8E0 A8FF Devanagari Extended|Devanagari
A900 A92F Kayah Li|Kayah Li
A930 A95F Rejang|Rejang
A960 A97F Hangul Jamo Extended-A|Hangul
A980 A9DF Javanese|Javanese
A9E0 A9FF Myanmar Extended-B|Myanmar
AA00 AA5F Cham|Cham
AA60 AA7F Myanmar Extended-A|Myanmar
AA80 AADF Tai Viet|Tai Viet
AAE0 AAFF Meetei Mayek Extensions|Meetei Mayek
AB00 AB2F Ethiopic Extended-A|Ethiopic
AB30 AB6F Latin Extended-E|Latin
AB70 ABBF Cherokee Supplement|Cherokee
ABC0 ABFF Meetei Mayek|Meetei Mayek
AC00 D7AF Hangul Syllables|Hangul
D7B0 D7FF Hangul Jamo Extended-B|Hangul
E000 F8FF Private Use Area
F900 FAFF CJK Compatibility Ideographs|Han
FB00 FB4F Alphabetic Presentation Forms
FB50 FDFF Arabic Presentation Forms-A|Arabic
FE00 FE0F Variation Selectors
FE10 FE1F Vertical Forms
FE20 FE2F Combining Half Marks
FE30 FE4F CJK Compatibility Forms
FE50 FE6F Small Form Variants
FE70 FEFF Arabic Presentation Forms-B|Arabic
FF00 FFEF Halfwidth and Fullwidth Forms
FFF0 FFFF Specials
10000 1007F Linear B Syllabary|Linear B
10080 100FF Linear B Ideograms|Linear B
10100 1013F Aegean Numbers
10140 1018F Ancient Greek Numbers|Greek
10190 101CF Ancient Symbols
101D0 101FF Phaistos Disc
10280 1029F Lycian|Lycian
102A0 102DF Carian|Carian
10300 1032F Old Italic|Old Italic
10330 1034F Gothic|Gothic
10380 1039F Ugaritic|Ugaritic
103A0 103DF Old Persian|Old Persian
10400 1044F Deseret|Deseret
10450 1047F Shavian|Shavian
10480 104AF Osmanya|Osmanya
10800 1083F Cypriot Syllabary|Cypriot
10900 1091F Phoenician|Phoenician
10A00 10A5F Kharoshthi|Kharoshthi
11000 1107F Brahmi|Brahmi
12000 123FF Cuneiform|Cuneiform
13000 1342F Egyptian Hieroglyphs|Egyptian Hieroglyphs
16800 16A3F Bamum Supplement|Bamum
1B000 1B0FF Kana Supplement|Hiragana
1B100 1B12F Kana Extended-A|Hiragana
1D000 1D0FF Byzantine Musical Symbols
1D100 1D1FF Musical Symbols
1D400 1D7FF Mathematical Alphanumeric Symbols
1EE00 1EEFF Arabic Mathematical Alphabetic Symbols
1F000 1F02F Mahjong Tiles
1F030 1F09F Domino Tiles
1F0A0 1F0FF Playing Cards
1F100 1F1FF Enclosed Alphanumeric Supplement
1F200 1F2FF Enclosed Ideographic Supplement
1F300 1F5FF Miscellaneous Symbols and Pictographs
1F600 1F64F Emoticons
1F650 1F67F Ornamental Dingbats
1F680 1F6FF Transport and Map Symbols
1F700 1F77F Alchemical Symbols
1F780 1F7FF Geometric Shapes Extended
1F800 1F8FF Supplemental Arrows-C
1F900 1F9FF Supplemental Symbols and Pictographs
1FA00 1FA6F Chess Symbols
1FA70 1FAFF Symbols and Pictographs Extended-A
1FB00 1FBFF Symbols for Legacy Computing
20000 2A6DF CJK Unified Ideographs Extension B|Han
2A700 2B73F CJK Unified Ideographs Extension C|Han
2B740 2B81F CJK Unified Ideographs Extension D|Han
2B820 2CEAF CJK Unified Ideographs Extension E|Han
2CEB0 2EBEF CJK Unified Ideographs Extension F|Han
2F800 2FA1F CJK Compatibility Ideographs Supplement|Han
30000 3134F CJK Unified Ideographs Extension G|Han
E0000 E007F Tags
E0100 E01EF Variation Selectors Supplement
F0000 FFFFF Supplementary Private Use Area-A
100000 10FFFF Supplementary Private Use Area-B`

export interface Block {
  start: number
  end: number
  name: string
  script?: string
}

export const BLOCKS: Block[] = TABLE.split('\n').map((line) => {
  const [start, end, ...rest] = line.split(' ')
  const [name, script] = rest.join(' ').split('|')
  return { start: parseInt(start!, 16), end: parseInt(end!, 16), name: name!, script }
})

export const OTHER: Block = { start: 0, end: 0x10ffff, name: 'Other' }

/** the block of each of the sorted code points, as consecutive groups */
export function groupByBlock(chars: number[]): Array<{ block: Block; chars: number[] }> {
  const groups: Array<{ block: Block; chars: number[] }> = []
  const other: number[] = []
  let b = 0
  for (const c of chars) {
    while (b < BLOCKS.length && BLOCKS[b]!.end < c) b++
    const block = BLOCKS[b]
    if (!block || block.start > c) {
      other.push(c)
      continue
    }
    const last = groups[groups.length - 1]
    if (last?.block === block) last.chars.push(c)
    else groups.push({ block, chars: [c] })
  }
  if (other.length) groups.push({ block: OTHER, chars: other })
  return groups
}

/** the scripts the code points cover, in table order */
export function scriptsOf(chars: number[]): string[] {
  const scripts = new Set<string>()
  for (const { block } of groupByBlock(chars)) if (block.script) scripts.add(block.script)
  return [...scripts]
}
