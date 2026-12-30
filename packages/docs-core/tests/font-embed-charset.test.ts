// SPDX-License-Identifier: Apache-2.0
// The charset of an embedded font's font table entry (docs/spec/font-embedding.md, section 5).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { codePageRange1 } from '@gladoffice/fonts/sfnt'
import type { EmbedFace, FontEmbedSetting } from '@gladoffice/platform/font-embed'
import { validateOoxml, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { embedDocxFonts, readDocxFontEmbedding } from '../src/font-embed/docx'
import { chooseCharset, type Charset } from '../src/font-embed/docx-charset'
import { docxFamilyCharsets, docxFontScan, docxFontUses } from '../src/font-embed/docx-font-uses'

const CARLITO = new Uint8Array(
  readFileSync(join(__dirname, '../../ui/src/fonts/Carlito-Regular.ttf')),
)
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const ON: FontEmbedSetting = { embed: true, scope: 'characters', families: null }
const BIT = { latin: 1 << 0, jis: 1 << 17, gb: 1 << 18, wansung: 1 << 19, big5: 1 << 20 }
const JOHAB = 1 << 21

/** Carlito with OS/2 ulCodePageRange1 set to `bits` (its checksums left stale) */
function withCodePages(bits: number): typeof CARLITO {
  const out = CARLITO.slice()
  const v = new DataView(out.buffer)
  for (let i = 0; i < v.getUint16(4); i++) {
    const entry = 12 + i * 16
    if (String.fromCharCode(...out.subarray(entry, entry + 4)) === 'OS/2')
      v.setUint32(v.getUint32(entry + 8) + 78, bits >>> 0)
  }
  return out
}

const run = (fonts: string, text: string, lang = '') =>
  `<w:r><w:rPr><w:rFonts ${fonts}/>${lang ? `<w:lang w:eastAsia="${lang}"/>` : ''}</w:rPr><w:t>${text}</w:t></w:r>`

interface Extra {
  defaults?: string
  fontTable?: string
  theme?: string
  settings?: string
}

function docx(body: string, extra: Extra = {}): Uint8Array {
  const rel = (id: string, type: string, target: string) =>
    `<Relationship Id="${id}" Type="${R}/${type}" Target="${target}"/>`
  const parts: Record<string, string> = {
    '[Content_Types].xml': `${DECL}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`,
    '_rels/.rels': `${DECL}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rel('rId1', 'officeDocument', 'word/document.xml')}</Relationships>`,
    'word/_rels/document.xml.rels': `${DECL}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rel('rId1', 'styles', 'styles.xml')}${extra.fontTable ? rel('rId2', 'fontTable', 'fontTable.xml') : ''}${extra.theme ? rel('rId3', 'theme', 'theme/theme1.xml') : ''}${extra.settings ? rel('rId4', 'settings', 'settings.xml') : ''}</Relationships>`,
    'word/styles.xml': `${DECL}<w:styles xmlns:w="${W}"><w:docDefaults><w:rPrDefault><w:rPr>${extra.defaults ?? ''}</w:rPr></w:rPrDefault></w:docDefaults></w:styles>`,
    'word/document.xml': `${DECL}<w:document xmlns:w="${W}"><w:body><w:p>${body}</w:p><w:sectPr/></w:body></w:document>`,
    ...(extra.fontTable ? { 'word/fontTable.xml': extra.fontTable } : {}),
    ...(extra.theme ? { 'word/theme/theme1.xml': extra.theme } : {}),
    ...(extra.settings ? { 'word/settings.xml': extra.settings } : {}),
  }
  return zipSync(Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, strToU8(v)])))
}

describe('the charset each family wants', () => {
  it("the East Asian charset follows the runs' eastAsia language, else their kana or Hangul", () => {
    const charsets = docxFamilyCharsets(
      unzipSync(
        docx(
          run('w:eastAsia="SC"', '中文', 'zh-CN') +
            run('w:eastAsia="TC"', '中文', 'zh-TW') +
            run('w:eastAsia="HK"', '中文', 'zh-HK') +
            run('w:eastAsia="JA"', '日本語', 'ja-JP') +
            run('w:eastAsia="KO"', '한국어', 'ko-KR') +
            run('w:eastAsia="Kana"', 'かな') +
            run('w:eastAsia="Halfwidth"', 'ｶﾀｶﾅ') +
            run('w:eastAsia="Hangul"', '한글') +
            run('w:eastAsia="Han"', '漢字') +
            run('w:ascii="Latin" w:hAnsi="Latin" w:eastAsia="Mixed"', 'Ab中文字', 'zh-CN') +
            run('w:eastAsia="Mixed"', 'かな') +
            // the same family spelled another way votes for it too
            run('w:eastAsia="mixed"', 'かな'),
        ),
      ),
    )
    expect(Object.fromEntries(charsets)).toEqual({
      sc: '86',
      tc: '88',
      hk: '88',
      ja: '80',
      ko: '81',
      kana: '80',
      halfwidth: '80',
      hangul: '81',
      // East Asian text with no language and no kana or Hangul
      han: '86',
      latin: '00',
      // three GB2312 characters against four kana
      mixed: '80',
    })
  })

  it('the eastAsia language comes from the document defaults', () => {
    const charsets = docxFamilyCharsets(
      unzipSync(
        docx(run('w:eastAsia="TC"', '中文'), {
          defaults: '<w:lang w:val="en-US" w:eastAsia="zh-TW"/>',
        }),
      ),
    )
    expect(charsets.get('tc')).toBe('88')
  })

  it('an East Asian theme font with an empty ea takes the script font of the theme language', () => {
    const theme = `${DECL}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="T"><a:themeElements><a:fontScheme name="T"><a:majorFont><a:latin typeface="Head"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Body"/><a:ea typeface=""/><a:cs typeface=""/><a:font script="Jpan" typeface="Theme JP"/><a:font script="Hans" typeface="Theme SC"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>`
    const body = run('w:eastAsiaTheme="minorEastAsia"', '日本語', 'ja-JP')
    const themeLang = (lang: string) =>
      `${DECL}<w:settings xmlns:w="${W}"><w:themeFontLang w:val="en-US" w:eastAsia="${lang}"/></w:settings>`
    // as the engine resolves it: without w:themeFontLang the empty slot is DengXian
    expect(Object.fromEntries(docxFamilyCharsets(unzipSync(docx(body, { theme }))))).toEqual({
      dengxian: '80',
    })
    expect(
      Object.fromEntries(
        docxFamilyCharsets(unzipSync(docx(body, { theme, settings: themeLang('ja-JP') }))),
      ),
    ).toEqual({ 'theme jp': '80' })
    expect(
      Object.fromEntries(
        docxFamilyCharsets(unzipSync(docx(body, { theme, settings: themeLang('zh-CN') }))),
      ),
    ).toEqual({ 'theme sc': '80' })
    // a language without a script entry takes Word's default for it, never the literal
    const heading = run(
      'w:eastAsiaTheme="majorEastAsia" w:eastAsia="Noto Sans CJK SC"',
      '見出し',
      'ja-JP',
    )
    expect(
      Object.fromEntries(
        docxFamilyCharsets(unzipSync(docx(heading, { theme, settings: themeLang('ja-JP') }))),
      ),
    ).toEqual({ 'yu gothic': '80' })
    // a literal eastAsia font of the run wins over the defaults' theme font
    const defaults = '<w:rFonts w:eastAsiaTheme="minorEastAsia"/>'
    expect(
      Object.fromEntries(
        docxFamilyCharsets(
          unzipSync(docx(run('w:eastAsia="Own"', '中文', 'zh-TW'), { theme, defaults })),
        ),
      ),
    ).toEqual({ own: '88' })
    // without a theme part Word draws the face of its own theme, not the literal beside it
    expect(
      Object.fromEntries(
        docxFamilyCharsets(
          unzipSync(
            docx(run('w:eastAsia="Literal" w:eastAsiaTheme="minorEastAsia"', '中文', 'zh-TW')),
          ),
        ),
      ),
    ).toEqual({ dengxian: '88' })
  })

  it('a Latin slot that references an East Asian theme font draws its characters in that font', () => {
    const theme = `${DECL}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="T"><a:themeElements><a:fontScheme name="T"><a:majorFont><a:latin typeface="Head"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Body"/><a:ea typeface=""/><a:cs typeface=""/><a:font script="Jpan" typeface="ＭＳ 明朝"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>`
    const settings = `${DECL}<w:settings xmlns:w="${W}"><w:themeFontLang w:val="en-US" w:eastAsia="ja-JP"/></w:settings>`
    const uses = docxFontUses(
      unzipSync(
        docx(
          run(
            'w:asciiTheme="minorEastAsia" w:eastAsiaTheme="minorEastAsia" w:hAnsiTheme="minorEastAsia"',
            '日時：2026/09/07',
          ),
          { theme, settings },
        ),
      ),
    )
    expect(uses).toEqual([{ family: 'ＭＳ 明朝', text: { regular: '日時：206/97' } }])
  })

  it('spaces other than U+0020 are characters the text draws', () => {
    const uses = docxFontUses(
      unzipSync(
        docx(run('w:ascii="Latin" w:hAnsi="Latin" w:eastAsia="CJK"', '10 000 a b\t中　文')),
      ),
    )
    expect(Object.fromEntries(uses.map((u) => [u.family, u.text.regular]))).toEqual({
      Latin: '10 a b',
      CJK: '中　文',
    })
  })

  it('text of another script wants a charset its faces declare', () => {
    const charsets = docxFamilyCharsets(
      unzipSync(
        docx(
          run('w:ascii="Latin" w:hAnsi="Latin" w:cs="Arabic"', 'Ab مرحبا') +
            run('w:ascii="Cyr" w:hAnsi="Cyr"', 'Привет 1') +
            run('w:ascii="Greek" w:hAnsi="Greek" w:eastAsia="Greek"', 'αβ 中文', 'zh-CN') +
            run('w:ascii="Accents" w:hAnsi="Accents"', 'Łódź Việt – → 😀') +
            run('w:ascii="Adlam" w:hAnsi="Adlam"', '𞤀𞤣𞤤𞤢𞤥') +
            run('w:ascii="Tifinagh" w:hAnsi="Tifinagh"', 'ⵜⴰⵎⴰⵣⵉⵖⵜ') +
            run('w:ascii="Phonetic" w:hAnsi="Phonetic"', 'a\u{1DF00}b'),
        ),
      ),
    )
    expect(Object.fromEntries(charsets)).toEqual({
      latin: '00',
      arabic: 'other',
      cyr: 'other',
      greek: '86',
      accents: '00',
      adlam: 'other',
      tifinagh: 'other',
      phonetic: '00',
    })
  })

  it('theme fonts are read as the engine reads them, with both theme languages', () => {
    const theme = `${DECL}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="T"><a:themeElements><a:fontScheme name="T"><a:majorFont><a:latin typeface="Head"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Body"/><a:ea typeface=""/><a:cs typeface=""/><a:font script="Hans" typeface="Theme SC"/><a:font script="Hant" typeface="Theme TC"/><a:font script="Arab" typeface="Arab Face"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>`
    for (const lang of ['zh-Hant', 'zh-Hant-TW']) {
      const settings = `${DECL}<w:settings xmlns:w="${W}"><w:themeFontLang w:val="en-US" w:eastAsia="${lang}" w:bidi="ar-SA"/></w:settings>`
      const uses = docxFontUses(
        unzipSync(
          docx(
            run('w:eastAsiaTheme="minorEastAsia"', '中文') +
              run('w:cstheme="minorBidi" w:ascii="Latin" w:hAnsi="Latin"', 'مرحبا'),
            { theme, settings },
          ),
        ),
      )
      expect(
        uses.map((u) => u.family),
        lang,
      ).toEqual(['Theme TC', 'Arab Face'])
    }
  })
})

describe('the charset written for the faces', () => {
  it('East Asian text gets the wanted charset all faces declare, else another, else a bit to set', () => {
    expect(chooseCharset('86', BIT.gb | BIT.jis | BIT.latin)).toEqual({ charset: '86' })
    // a Traditional Chinese face (Big5, no GB2312) in text tagged zh-CN
    expect(chooseCharset('86', BIT.big5 | BIT.jis | BIT.latin)).toEqual({ charset: '88' })
    // the wanted charset's own order: Japanese prefers GB2312 to Big5 after Shift-JIS
    expect(chooseCharset('80', BIT.gb | BIT.big5)).toEqual({ charset: '86' })
    expect(chooseCharset('88', BIT.jis | BIT.wansung)).toEqual({ charset: '80' })
    expect(chooseCharset('81', BIT.wansung | BIT.gb)).toEqual({ charset: '81' })
    // no East Asian code page at all: the wanted charset and its bit
    expect(chooseCharset('86', BIT.latin)).toEqual({ charset: '86', bit: 18 })
    expect(chooseCharset('88', 0)).toEqual({ charset: '88', bit: 20 })
    expect(chooseCharset('80', BIT.latin)).toEqual({ charset: '80', bit: 17 })
    // Johab alone does not count for Korean: Word draws Hangul with Batang under 82
    expect(chooseCharset('81', JOHAB | BIT.latin)).toEqual({ charset: '81', bit: 19 })
  })

  it('Latin-only text gets 00 and bit 0, no text the declared charset, and never 82', () => {
    expect(chooseCharset('00', BIT.latin | BIT.gb)).toEqual({ charset: '00' })
    expect(chooseCharset('00', BIT.big5)).toEqual({ charset: '00', bit: 0 })
    expect(chooseCharset(undefined, BIT.big5 | BIT.jis)).toEqual({ charset: '88' })
    expect(chooseCharset(undefined, BIT.latin)).toEqual({ charset: '00' })
    expect(chooseCharset(undefined, JOHAB)).toEqual({ charset: '00' })
    const bits = [0, 17, 18, 19, 20, 21]
    const wants: (Charset | undefined)[] = [undefined, '00', '80', '81', '86', '88']
    for (let mask = 0; mask < 1 << bits.length; mask++) {
      const declared = bits.reduce((sum, bit, i) => (mask & (1 << i) ? sum | (1 << bit) : sum), 0)
      for (const want of wants) {
        const { charset, bit } = chooseCharset(want, declared)
        expect(['00', '80', '81', '86', '88']).toContain(charset)
        expect(bit).not.toBe(21)
        // text needs every face to declare the written charset, as it is or with the bit set
        const needed = { '00': 0, '80': 17, '81': 19, '86': 18, '88': 20 }[charset as Charset]
        if (want) expect(declared & (1 << needed) || bit === needed).toBeTruthy()
        else expect(bit).toBeUndefined()
      }
    }
  })

  it('text of another script keeps a charset its faces declare and sets no bit', () => {
    const ARABIC = 1 << 6
    const CYRILLIC = 1 << 2
    expect(chooseCharset('other', ARABIC)).toEqual({ charset: 'B2' })
    expect(chooseCharset('other', ARABIC | BIT.latin, 'B2')).toEqual({ charset: 'B2' })
    expect(chooseCharset('other', ARABIC | BIT.latin)).toEqual({ charset: '00' })
    expect(chooseCharset('other', CYRILLIC | ARABIC)).toEqual({ charset: 'CC' })
    // the entry's own charset when the faces declare none of them, else 00
    expect(chooseCharset('other', 0, 'B2')).toEqual({ charset: 'B2' })
    expect(chooseCharset('other', BIT.gb, 'CC')).toEqual({ charset: 'CC' })
    expect(chooseCharset('other', 0)).toEqual({ charset: '00' })
    // a stored face without text: an East Asian charset first, else as other text
    expect(chooseCharset(undefined, ARABIC)).toEqual({ charset: 'B2' })
    expect(chooseCharset(undefined, BIT.gb | ARABIC)).toEqual({ charset: '86' })
    // Latin text still gets 00 and its bit, whatever the entry said
    expect(chooseCharset('00', ARABIC, 'B2')).toEqual({ charset: '00', bit: 0 })
  })
})

const entryOf = (table: string, family: string) =>
  new RegExp(`<w:font w:name="${family}">[\\s\\S]*?</w:font>`).exec(table)?.[0] ?? ''
const charsetIn = (table: string, family: string) =>
  /<w:charset w:val="([0-9A-F]{2})"\/>/.exec(entryOf(table, family))?.[1]
const face = (
  family: string,
  bytes: Uint8Array,
  style: EmbedFace['style'] = 'regular',
): EmbedFace => ({ family, style, bytes, stored: false })

describe('the font table entry of an embedded font', () => {
  it("each embedded font's fontTable entry carries the charset of its script, CJK over Latin", async () => {
    const source = docx(
      run('w:ascii="Sans SC" w:hAnsi="Sans SC" w:eastAsia="Sans SC"', 'Ab 中文', 'zh-CN') +
        run('w:eastAsia="Sans TC"', '中文', 'zh-TW') +
        run('w:eastAsia="Sans JP"', 'かな') +
        run('w:eastAsia="Sans KR"', '한글', 'ko-KR') +
        run('w:ascii="Serif" w:hAnsi="Serif"', 'Latin') +
        run('w:ascii="CJK Latin" w:hAnsi="CJK Latin"', 'Latin only') +
        run('w:eastAsia="TC in SC"', '中文', 'zh-CN'),
    )
    const faces = [
      ...['Sans SC', 'Sans TC', 'Sans JP', 'Sans KR', 'Serif'].map((f) => face(f, CARLITO)),
      face('CJK Latin', withCodePages(BIT.big5)),
      face('TC in SC', withCodePages(BIT.big5 | BIT.jis | BIT.latin)),
      face('TC in SC', withCodePages(BIT.big5 | BIT.jis | BIT.latin), 'bold'),
    ]
    const out = await embedDocxFonts(source, faces, ON)
    const table = strFromU8(unzipSync(out)['word/fontTable.xml'])
    expect(charsetIn(table, 'Sans SC')).toBe('86')
    expect(charsetIn(table, 'Sans TC')).toBe('88')
    expect(charsetIn(table, 'Sans JP')).toBe('80')
    expect(charsetIn(table, 'Sans KR')).toBe('81')
    expect(charsetIn(table, 'Serif')).toBe('00')
    expect(charsetIn(table, 'CJK Latin')).toBe('00')
    expect(charsetIn(table, 'TC in SC')).toBe('88')
    // Carlito's PANOSE: Latin text, sans serif, proportional
    expect(entryOf(table, 'Serif')).toMatch(
      /^<w:font w:name="Serif"><w:panose1 w:val="020F0502020204030204"\/><w:charset w:val="00"\/><w:family w:val="swiss"\/><w:pitch w:val="variable"\/><w:embedRegular /,
    )
  })

  it("a save's one scan gives the faces and the charsets, and the writer does not scan again", async () => {
    const source = docx(
      run('w:eastAsia="Sans JP"', 'かな') + run('w:ascii="Serif" w:hAnsi="Serif"', 'Latin'),
    )
    const parts = unzipSync(source)
    const scan = docxFontScan(parts, ['Kept'])
    expect(scan.uses).toEqual(docxFontUses(parts, ['Kept']))
    expect(scan.charsets).toEqual(docxFamilyCharsets(parts))
    // the writer takes the scan's charsets as they are: a planted one shows it did not walk
    const planted = new Map(scan.charsets).set('serif', '81')
    const out = await embedDocxFonts(
      source,
      [face('Sans JP', CARLITO), face('Serif', CARLITO)],
      ON,
      planted,
    )
    const table = strFromU8(unzipSync(out)['word/fontTable.xml'])
    expect(charsetIn(table, 'Sans JP')).toBe('80')
    expect(charsetIn(table, 'Serif')).toBe('81')
  })

  it('every face of a family declares the written charset after the save', async () => {
    const source = docx(
      run('w:eastAsia="Plain"', '中文', 'zh-CN') +
        run('w:eastAsia="Split"', '中文', 'zh-CN') +
        run('w:eastAsia="TC in SC"', '中文', 'zh-CN') +
        run('w:ascii="Latin" w:hAnsi="Latin"', 'Latin'),
    )
    const tc = withCodePages(BIT.big5 | BIT.latin)
    const out = await embedDocxFonts(
      source,
      [
        // a CJK face without any code page bit
        face('Plain', withCodePages(0)),
        face('Plain', withCodePages(0), 'bold'),
        // GB2312 in the Regular only
        face('Split', withCodePages(BIT.gb | BIT.latin)),
        face('Split', withCodePages(BIT.latin), 'bold'),
        face('TC in SC', tc),
        face('Latin', withCodePages(BIT.jis)),
      ],
      ON,
    )
    const table = strFromU8(unzipSync(out)['word/fontTable.xml'])
    const bits = (family: string) =>
      readDocxFontEmbedding(out)
        .stored.filter((f) => f.family === family)
        .map((f) => codePageRange1(f.bytes)! >>> 0)
    expect(charsetIn(table, 'Plain')).toBe('86')
    expect(bits('Plain')).toEqual([BIT.gb, BIT.gb])
    expect(charsetIn(table, 'Split')).toBe('86')
    expect(bits('Split')).toEqual([BIT.gb | BIT.latin, BIT.gb | BIT.latin])
    // a face that declares the charset is written unchanged
    expect(charsetIn(table, 'TC in SC')).toBe('88')
    expect(readDocxFontEmbedding(out).stored.find((f) => f.family === 'TC in SC')!.bytes).toEqual(
      tc,
    )
    expect(charsetIn(table, 'Latin')).toBe('00')
    expect(bits('Latin')).toEqual([(BIT.jis | BIT.latin) >>> 0])
    // the stored faces now declare it: a second save changes nothing
    const stored = readDocxFontEmbedding(out).stored.map((f) => ({ ...f, stored: true }))
    expect(await embedDocxFonts(out, stored, ON)).toBe(out)
  })

  it('a stored face without the bit is written again with it', async () => {
    const latin = withCodePages(BIT.latin)
    const first = await embedDocxFonts(
      docx(run('w:ascii="Plain" w:hAnsi="Plain"', 'Latin')),
      [face('Plain', latin)],
      ON,
    )
    const parts = unzipSync(first)
    const odttf = Object.keys(parts).find((name) => name.endsWith('.odttf'))!
    // the text becomes Chinese: the stored face lacks GB2312
    parts['word/document.xml'] = unzipSync(docx(run('w:eastAsia="Plain"', '中文', 'zh-CN')))[
      'word/document.xml'
    ]
    const edited = zipSync(parts)
    const stored = readDocxFontEmbedding(edited).stored.map((f) => ({ ...f, stored: true }))
    expect(stored[0]!.bytes).toEqual(latin)
    const again = await embedDocxFonts(edited, stored, ON)
    expect(again).not.toBe(edited)
    const written = readDocxFontEmbedding(again).stored
    expect(written).toHaveLength(1)
    expect(codePageRange1(written[0]!.bytes)! & BIT.gb).toBe(BIT.gb)
    expect(Object.keys(unzipSync(again)).filter((name) => name.endsWith('.odttf'))).toEqual([odttf])
    expect(unzipSync(again)[odttf]).not.toEqual(parts[odttf])
  })

  it("an Arabic family's B2 survives a save and its faces keep their bits", async () => {
    const arabic = withCodePages(1 << 6)
    const table = `${DECL}<w:fonts xmlns:w="${W}" xmlns:r="${R}"><w:font w:name="Sans Arabic"><w:charset w:val="B2"/></w:font><w:font w:name="Both"><w:charset w:characterSet="windows-1256" w:val="B2"/></w:font></w:fonts>`
    const both = await embedDocxFonts(
      docx(run('w:ascii="Both" w:hAnsi="Both" w:cs="Both"', 'مرحبا'), { fontTable: table }),
      [face('Both', withCodePages((1 << 6) | BIT.latin))],
      ON,
    )
    expect(charsetIn(strFromU8(unzipSync(both)['word/fontTable.xml']), 'Both')).toBe('B2')
    const out = await embedDocxFonts(
      docx(run('w:ascii="Sans Arabic" w:hAnsi="Sans Arabic" w:cs="Sans Arabic"', 'مرحبا 12'), {
        fontTable: table,
      }),
      [face('Sans Arabic', arabic)],
      ON,
    )
    expect(charsetIn(strFromU8(unzipSync(out)['word/fontTable.xml']), 'Sans Arabic')).toBe('B2')
    const stored = readDocxFontEmbedding(out).stored
    expect(stored.map((f) => f.bytes)).toEqual([arabic])
    expect(
      await embedDocxFonts(
        out,
        stored.map((f) => ({ ...f, stored: true })),
        ON,
      ),
    ).toBe(out)
  })

  it('a file embedded without a charset gains it on an otherwise unchanged save', async () => {
    const sc = face('Sans SC', withCodePages(BIT.gb | BIT.latin))
    const saved = unzipSync(
      await embedDocxFonts(docx(run('w:eastAsia="Sans SC"', '中文', 'zh-CN')), [sc], ON),
    )
    saved['word/fontTable.xml'] = strToU8(
      strFromU8(saved['word/fontTable.xml']).replace(/<w:charset [^>]*\/>/, ''),
    )
    const old = zipSync(saved)
    const again = await embedDocxFonts(old, [{ ...sc, stored: true }], ON)
    expect(again).not.toBe(old)
    expect(strFromU8(unzipSync(again)['word/fontTable.xml'])).toContain('<w:charset w:val="86"/>')
    expect(await embedDocxFonts(again, [{ ...sc, stored: true }], ON)).toBe(again)
  })

  it.skipIf(!xmllintAvailable())(
    'an existing charset is replaced and PANOSE, family and pitch are added in CT_Font order',
    async () => {
      const table = `${DECL}<w:fonts xmlns:w="${W}" xmlns:r="${R}"><w:font w:name="Sans SC"><w:altName w:val="SC"/><w:charset w:val="00"/><w:family w:val="auto"/><w:sig w:usb0="00000001" w:usb1="08010000" w:usb2="00000010" w:usb3="00000000" w:csb0="00060001" w:csb1="00000000"/></w:font></w:fonts>`
      const out = await embedDocxFonts(
        docx(run('w:eastAsia="Sans SC"', '中文', 'zh-CN'), { fontTable: table }),
        [face('Sans SC', CARLITO)],
        ON,
      )
      expect(entryOf(strFromU8(unzipSync(out)['word/fontTable.xml']), 'Sans SC')).toMatch(
        /^<w:font w:name="Sans SC"><w:altName w:val="SC"\/><w:panose1 w:val="020F0502020204030204"\/><w:charset w:val="86"\/><w:family w:val="auto"\/><w:pitch w:val="variable"\/><w:sig [^>]*\/><w:embedRegular /,
      )
      expect((await validateOoxml(out)).filter((p) => p.part === 'word/fontTable.xml')).toEqual([])
    },
  )
})
