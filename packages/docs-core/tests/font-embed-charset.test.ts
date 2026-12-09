// SPDX-License-Identifier: Apache-2.0
// The charset of an embedded font's font table entry (docs/spec/font-embedding.md, section 5).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import type { FontEmbedSetting } from '@gladoffice/platform/font-embed'
import { validateOoxml, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { embedDocxFonts } from '../src/font-embed/docx'
import { faceCharset } from '../src/font-embed/docx-charset'
import { docxEastAsianCharsets } from '../src/font-embed/docx-font-uses'

const CARLITO = new Uint8Array(
  readFileSync(join(__dirname, '../../ui/src/fonts/Carlito-Regular.ttf')),
)
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const ON: FontEmbedSetting = { embed: true, scope: 'characters', families: null }

/** Carlito with OS/2 ulCodePageRange1 set to `bits` */
function withCodePages(bits: number): Uint8Array {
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

function docx(body: string, settings?: string, fontTable?: string): Uint8Array {
  const parts: Record<string, string> = {
    '[Content_Types].xml': `${DECL}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`,
    '_rels/.rels': `${DECL}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/_rels/document.xml.rels': `${DECL}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/styles" Target="styles.xml"/>${fontTable ? `<Relationship Id="rId2" Type="${R}/fontTable" Target="fontTable.xml"/>` : ''}</Relationships>`,
    'word/styles.xml': `${DECL}<w:styles xmlns:w="${W}"><w:docDefaults><w:rPrDefault><w:rPr>${settings ?? ''}</w:rPr></w:rPrDefault></w:docDefaults></w:styles>`,
    'word/document.xml': `${DECL}<w:document xmlns:w="${W}"><w:body><w:p>${body}</w:p><w:sectPr/></w:body></w:document>`,
    ...(fontTable ? { 'word/fontTable.xml': fontTable } : {}),
  }
  return zipSync(Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, strToU8(v)])))
}

describe('East Asian charset of a family', () => {
  it("the East Asian charset follows the runs' eastAsia language, else their kana or Hangul", () => {
    const charsets = docxEastAsianCharsets(
      unzipSync(
        docx(
          run('w:eastAsia="SC"', '中文', 'zh-CN') +
            run('w:eastAsia="TC"', '中文', 'zh-TW') +
            run('w:eastAsia="HK"', '中文', 'zh-HK') +
            run('w:eastAsia="JA"', '日本語', 'ja-JP') +
            run('w:eastAsia="KO"', '한국어', 'ko-KR') +
            run('w:eastAsia="Kana"', 'かな') +
            run('w:eastAsia="Hangul"', '한글') +
            run('w:eastAsia="Han"', '漢字') +
            run('w:ascii="Latin" w:hAnsi="Latin" w:eastAsia="Mixed"', 'Ab中文字', 'zh-CN') +
            run('w:eastAsia="Mixed"', 'かな'),
        ),
      ),
    )
    expect(Object.fromEntries(charsets)).toEqual({
      SC: '86',
      TC: '88',
      HK: '88',
      JA: '80',
      KO: '81',
      Kana: '80',
      Hangul: '81',
      // three GB2312 characters against two kana
      Mixed: '86',
    })
  })

  it('the eastAsia language comes from the document defaults', () => {
    const charsets = docxEastAsianCharsets(
      unzipSync(docx(run('w:eastAsia="TC"', '中文'), '<w:lang w:val="en-US" w:eastAsia="zh-TW"/>')),
    )
    expect(charsets.get('TC')).toBe('88')
  })

  it("a face's code page bits give the charset when no East Asian run uses the family", () => {
    expect(faceCharset([CARLITO])).toBe('00')
    expect(faceCharset([withCodePages(1 << 18)])).toBe('86')
    // Noto Sans SC's subsets set Shift-JIS and GB2312
    expect(faceCharset([withCodePages((1 << 17) | (1 << 18) | 1)])).toBe('86')
    expect(faceCharset([withCodePages(1 << 20)])).toBe('88')
    expect(faceCharset([withCodePages(1 << 17)])).toBe('80')
    expect(faceCharset([withCodePages(1 << 19)])).toBe('81')
    expect(faceCharset([CARLITO, withCodePages(1 << 19)])).toBe('81')
    expect(faceCharset([new Uint8Array(8)])).toBe('00')
  })
})

const entryOf = (table: string, family: string) =>
  new RegExp(`<w:font w:name="${family}">[\\s\\S]*?</w:font>`).exec(table)?.[0] ?? ''

describe('the font table entry of an embedded font', () => {
  it("each embedded font's fontTable entry carries the charset of its script, CJK over Latin", async () => {
    const source = docx(
      run('w:ascii="Sans SC" w:hAnsi="Sans SC" w:eastAsia="Sans SC"', 'Ab 中文', 'zh-CN') +
        run('w:eastAsia="Sans TC"', '中文', 'zh-TW') +
        run('w:eastAsia="Sans JP"', 'かな') +
        run('w:eastAsia="Sans KR"', '한글', 'ko-KR') +
        run('w:ascii="Serif" w:hAnsi="Serif"', 'Latin') +
        run('w:ascii="Unused CJK" w:hAnsi="Unused CJK"', 'Latin only'),
    )
    const faces = ['Sans SC', 'Sans TC', 'Sans JP', 'Sans KR', 'Serif'].map((family) => ({
      family,
      style: 'regular' as const,
      bytes: CARLITO,
      stored: false,
    }))
    faces.push({
      family: 'Unused CJK',
      style: 'regular',
      bytes: withCodePages(1 << 20),
      stored: false,
    })
    const table = strFromU8(
      unzipSync(await embedDocxFonts(source, faces, ON))['word/fontTable.xml'],
    )
    const charset = (family: string) =>
      /<w:charset w:val="([0-9A-F]{2})"\/>/.exec(entryOf(table, family))?.[1]
    expect(charset('Sans SC')).toBe('86')
    expect(charset('Sans TC')).toBe('88')
    expect(charset('Sans JP')).toBe('80')
    expect(charset('Sans KR')).toBe('81')
    expect(charset('Serif')).toBe('00')
    expect(charset('Unused CJK')).toBe('88')
    // Carlito's PANOSE: Latin text, sans serif, proportional
    expect(entryOf(table, 'Serif')).toMatch(
      /^<w:font w:name="Serif"><w:panose1 w:val="020F0502020204030204"\/><w:charset w:val="00"\/><w:family w:val="swiss"\/><w:pitch w:val="variable"\/><w:embedRegular /,
    )
  })

  it('a file embedded without a charset gains it on an otherwise unchanged save', async () => {
    const face = { family: 'Sans SC', style: 'regular' as const, bytes: CARLITO, stored: false }
    const saved = unzipSync(
      await embedDocxFonts(docx(run('w:eastAsia="Sans SC"', '中文', 'zh-CN')), [face], ON),
    )
    saved['word/fontTable.xml'] = strToU8(
      strFromU8(saved['word/fontTable.xml']).replace(/<w:charset [^>]*\/>/, ''),
    )
    const old = zipSync(saved)
    const again = await embedDocxFonts(old, [{ ...face, stored: true }], ON)
    expect(again).not.toBe(old)
    expect(strFromU8(unzipSync(again)['word/fontTable.xml'])).toContain('<w:charset w:val="86"/>')
    expect(await embedDocxFonts(again, [{ ...face, stored: true }], ON)).toBe(again)
  })

  it.skipIf(!xmllintAvailable())(
    'an existing charset is replaced and PANOSE, family and pitch are added in CT_Font order',
    async () => {
      const table = `${DECL}<w:fonts xmlns:w="${W}" xmlns:r="${R}"><w:font w:name="Sans SC"><w:altName w:val="SC"/><w:charset w:val="00"/><w:family w:val="auto"/><w:sig w:usb0="00000001" w:usb1="08010000" w:usb2="00000010" w:usb3="00000000" w:csb0="00060001" w:csb1="00000000"/></w:font></w:fonts>`
      const out = await embedDocxFonts(
        docx(run('w:eastAsia="Sans SC"', '中文', 'zh-CN'), undefined, table),
        [{ family: 'Sans SC', style: 'regular', bytes: CARLITO, stored: false }],
        ON,
      )
      expect(entryOf(strFromU8(unzipSync(out)['word/fontTable.xml']), 'Sans SC')).toMatch(
        /^<w:font w:name="Sans SC"><w:altName w:val="SC"\/><w:panose1 w:val="020F0502020204030204"\/><w:charset w:val="86"\/><w:family w:val="auto"\/><w:pitch w:val="variable"\/><w:sig [^>]*\/><w:embedRegular /,
      )
      expect((await validateOoxml(out)).filter((p) => p.part === 'word/fontTable.xml')).toEqual([])
    },
  )
})
