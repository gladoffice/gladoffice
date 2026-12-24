// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  decodeTextAs,
  decodeText as decodeUnicodeText,
  encodeText as encodeUnicodeText,
  isTextFile as isUnicodeTextFile,
  LEGACY_ENCODING_BY_LANG,
} from '../src/text'
import {
  decodeText,
  detectLegacyEncoding,
  encodeText,
  isDoubtful,
  isTextFile,
} from '../src/text-legacy'

const bytes = (...values: number[]) => new Uint8Array(values)

describe('text files', () => {
  it('reads UTF-8 with and without a BOM and writes them back identically', () => {
    const plain = new TextEncoder().encode('héllo\nworld')
    const decoded = decodeText(plain)
    expect(decoded).toEqual({ text: 'héllo\nworld', encoding: 'utf-8', bom: false })
    expect(encodeText(decoded!.text, decoded!.encoding, decoded!.bom)).toEqual(plain)

    const withBom = bytes(0xef, 0xbb, 0xbf, ...new TextEncoder().encode('x'))
    expect(decodeText(withBom)).toEqual({ text: 'x', encoding: 'utf-8', bom: true })
    expect(encodeText('x', 'utf-8', true)).toEqual(withBom)
  })

  it('reads and writes UTF-16 with a BOM in both byte orders', () => {
    const le = bytes(0xff, 0xfe, 0x41, 0x00, 0x42, 0x00)
    const be = bytes(0xfe, 0xff, 0x00, 0x41, 0x00, 0x42)
    expect(decodeText(le)).toEqual({ text: 'AB', encoding: 'utf-16le', bom: true })
    expect(decodeText(be)).toEqual({ text: 'AB', encoding: 'utf-16be', bom: true })
    expect(encodeText('AB', 'utf-16le', true)).toEqual(le)
    expect(encodeText('AB', 'utf-16be', true)).toEqual(be)
  })

  it('binary bytes are still refused', () => {
    expect(decodeText(bytes(0x50, 0x4b, 0x03, 0x04, 0x00, 0x00))).toBeNull()
    expect(isTextFile(bytes(0x00, 0x01, 0x02))).toBe(false)
    // no NUL, but control bytes everywhere
    const controls = Uint8Array.from({ length: 400 }, (_, index) => (index % 3 === 0 ? 2 : 0x41))
    expect(isTextFile(controls)).toBe(false)
    expect(isTextFile(new TextEncoder().encode('# notes'))).toBe(true)
    expect(isTextFile(new Uint8Array())).toBe(true)
    // a legacy-encoded file is text now
    expect(isTextFile(bytes(0x63, 0x61, 0x66, 0xe9))).toBe(true)
  })

  it('a NUL after the first 8 KB still makes the file binary', () => {
    const data = new Uint8Array(9000).fill(0x61)
    data[8500] = 0
    expect(isTextFile(data)).toBe(false)
  })

  it('GBK, Big5, Shift-JIS and EUC-KR text is detected and decoded', () => {
    const samples = [
      ['gb18030', '城市和人口，东京有三千七百万人。这是简体中文的文本。\n'],
      ['big5', '城市與人口，東京有三千七百萬人。這是繁體中文的文本。\n'],
      ['shift_jis', 'これは日本語のテキストです。東京の人口はとても多いです。\n'],
      ['euc-kr', '이것은 한국어 텍스트입니다. 서울은 큰 도시입니다.\n'],
      ['windows-1252', 'Café crème, naïve façade – déjà vu.\n'],
    ] as const
    for (const [encoding, text] of samples) {
      const encoded = encodeText(text, encoding, false)!
      const decoded = decodeText(encoded, LEGACY_ENCODING_BY_LANG[langOf(encoding)])
      expect(decoded, encoding).toEqual({ text, encoding, bom: false })
    }
  })

  it('Shift-JIS and EUC-KR text is told from GBK by its kana and hangul, without a hint', () => {
    const samples = [
      ['shift_jis', '東京の人口は約千四百万人です。\r\n二行目です。\r\n'],
      ['shift_jis', 'これは日本語のテキストです。東京の人口はとても多いです。\n'],
      ['shift_jis', '会議は明日の午前十時から始まります。資料を持ってきてください。\n'],
      ['euc-kr', '서울의 인구는 약 천만 명입니다.\r\n둘째 줄입니다.\r\n'],
      ['euc-kr', '이것은 한국어 텍스트입니다. 서울은 큰 도시입니다.\n'],
      ['euc-kr', '회의는 내일 오전 열 시에 시작합니다. 자료를 가져오세요.\n'],
      ['gb18030', '城市和人口：东京有三千七百万人。\r\n第二行文字。\r\n'],
      ['gb18030', '城市和人口，东京有三千七百万人。这是简体中文的文本。\n'],
      ['gb18030', '会议明天上午十点开始，请带上资料。我们讨论今年的计划和预算。\n'],
      ['gb18030', '数据显示，这个地区的经济增长速度很快，主要来自工业和服务业。\n'],
      ['big5', '臺北市的人口約兩百五十萬。\r\n第二行。\r\n'],
      ['big5', '會議明天上午十點開始，請帶上資料。\n'],
    ] as const
    for (const [encoding, text] of samples) {
      const encoded = encodeText(text, encoding, false)!
      expect(detectLegacyEncoding(encoded), text).toBe(encoding)
      expect(decodeText(encoded)?.text).toBe(text)
    }
  })

  it('Western (Windows-1252) text with accents inside words is not read as GBK or Big5, with or without a CJK hint', () => {
    const samples = [
      // the corpus CSVs (test depth, 2026-11-18): Latin-1 German with ; and decimal commas
      'Stadt;Einwohner;Fläche\nMünchen;1.512.491;310,7\nKöln;1.084.831;405,0\nDüsseldorf;629.047;217,4\n',
      'name;price\nCafé;3,50\nCrème brûlée;7,25\nNaïve – “quoted”;1,00\n',
      'Le château était très élégant; la forêt près du lac reçoit beaucoup de visiteurs.\n',
      'El niño comió una piña en Málaga; mañana el señor viajará a Cádiz.\n',
      'Größe,Straße,Übergabe,Bestätigung\nKühlschrank,Öffnungszeiten,Gebühren,Aufzüge\n',
      'Ação,Coração,Informação\nSão Paulo,Brasília,Belém\n',
    ]
    for (const text of samples) {
      const encoded = encodeText(text, 'windows-1252', false)!
      for (const hint of [undefined, 'gb18030', 'big5', 'shift_jis', 'euc-kr']) {
        expect(decodeText(encoded, hint), `${hint}: ${text}`).toEqual({
          text,
          encoding: 'windows-1252',
          bom: false,
        })
      }
    }
  })

  it('text in an encoding that is never detected is doubtful, and reads and writes in it', () => {
    const samples = [
      ['windows-874', 'สวัสดีครับ คุณเป็นอย่างไรบ้าง\nเราต้องไปเดี๋ยวนี้ ก่อนที่มันจะสายเกินไป\n'],
      ['windows-1251', 'Привет, как дела?\nНам нужно идти прямо сейчас, пока не поздно.\n'],
      ['windows-1253', 'Γεια σου, τι κάνεις;\nΠρέπει να φύγουμε τώρα.\n'],
      ['windows-1255', 'שלום, מה שלומך?\nאני לא יודע מה לעשות\n'],
      ['windows-1256', 'مرحبا، كيف حالك؟\nلا أعرف ماذا أفعل\n'],
      ['windows-1254', 'Ne yapacağımı bilmiyorum.\nÇok geç olmadan şimdi gitmemiz gerekiyor.\n'],
      ['windows-1250', 'Cześć, jak się masz?\nMusimy iść teraz, zanim będzie za późno.\n'],
      ['windows-1250', 'Nevím, co mám dělat.\nMusíme jít hned, než bude příliš pozdě.\n'],
    ] as const
    for (const [encoding, text] of samples) {
      const encoded = encodeText(text, encoding, false)!
      const read = decodeText(encoded)!
      expect(isDoubtful(read) || read.text.includes('\uFFFD'), text).toBe(true)
      expect(decodeTextAs(encoded, encoding).text).toBe(text)
    }
  })

  it('text whose encoding is found is not doubtful', () => {
    const samples = [
      ['windows-1252', 'Wir müssen jetzt gehen, bevor es zu spät ist. Das Café schließt.\n'],
      ['windows-1252', 'Où est-elle ? « Déjà vu », ça ne va pas. Ma chère sœur…\n'],
      ['windows-1252', '¿Cómo estás? ¡No sé qué hacer, señor!\n'],
      ['windows-1252', 'Não sei o que fazer, irmão. Você está à parte.\n'],
      ['windows-1252', 'Þakka þér fyrir allt. Ég veit ekki hvað ég á að gera.\n'],
      ['windows-1252', 'Jeg ved ikke, hvad jeg skal gøre på øen.\n'],
      ['gb18030', '我们现在必须走，不然就太晚了。\n'],
      ['big5', '我們現在必須走，不然就太晚了。\n'],
      ['shift_jis', '手遅れになる前に行かなければ。\n'],
      ['euc-kr', '너무 늦기 전에 지금 가야 해요.\n'],
      ['utf-8', 'Привет\n'],
    ] as const
    for (const [encoding, text] of samples) {
      const read = decodeText(encodeText(text, encoding, false)!)!
      expect(read, text).toEqual({ text, encoding, bom: false })
      expect(isDoubtful(read), text).toBe(false)
    }
  })

  it('CJK text mixed with Latin words is still read in its own encoding', () => {
    const samples = [
      ['gb18030', 'Excel表格的使用方法：打开Windows系统的设置，选择Office软件。\n'],
      ['gb18030', '姓名,城市,金额\n张三,北京,100\n李四,上海,200.5\n'],
      ['big5', '使用Windows系統的設定，選擇Office軟體與Excel表格。\n'],
      ['shift_jis', 'WindowsのPC設定でExcelを開きます。名前,都市\n'],
      ['euc-kr', 'Windows에서 Excel 파일을 엽니다. 이름,도시\n'],
    ] as const
    for (const [encoding, text] of samples) {
      const encoded = encodeText(text, encoding, false)!
      const decoded = decodeText(encoded, LEGACY_ENCODING_BY_LANG[langOf(encoding)])
      expect(decoded, text).toEqual({ text, encoding, bom: false })
    }
  })

  it('GBK text with curly quotes, dashes and ellipses is not read as Big5', () => {
    // GBK's full-width punctuation (，：) reads as Big5 bopomofo, and its “” —— ……
    // as ideographs there: dialogue in Chinese prose went to Big5 even with a zh hint
    const text = '他说：“今天天气很好，我们去公园吧。”她回答：“好啊——不过要早点回来……”\n'
    const encoded = encodeText(text, 'gb18030', false)!
    expect(detectLegacyEncoding(encoded)).toBe('gb18030')
    expect(decodeText(encoded)?.text).toBe(text)
    expect(decodeText(encoded, LEGACY_ENCODING_BY_LANG.zh)?.text).toBe(text)
  })

  it('the preferred encoding breaks a tie between legacy encodings', () => {
    // these bytes decode to plausible CJK in both GBK and Shift-JIS
    const text = '都市,人口\n東京,37\n'
    const encoded = encodeText(text, 'shift_jis', false)!
    expect(detectLegacyEncoding(encoded)).not.toBe('shift_jis')
    expect(detectLegacyEncoding(encoded, 'shift_jis')).toBe('shift_jis')
    expect(decodeText(encoded, LEGACY_ENCODING_BY_LANG.ja)?.text).toBe(text)
    expect(LEGACY_ENCODING_BY_LANG).toMatchObject({
      zh: 'gb18030',
      'zh-TW': 'big5',
      ja: 'shift_jis',
      ko: 'euc-kr',
    })
  })

  it('UTF-16 without a BOM is detected in both byte orders', () => {
    const le = encodeText('name,city\n名前,東京\n', 'utf-16le', false)
    const be = encodeText('name,city\n名前,東京\n', 'utf-16be', false)
    expect(decodeText(le)).toEqual({
      text: 'name,city\n名前,東京\n',
      encoding: 'utf-16le',
      bom: false,
    })
    expect(decodeText(be)).toEqual({
      text: 'name,city\n名前,東京\n',
      encoding: 'utf-16be',
      bom: false,
    })
  })

  it('GB18030 text with only a few four-byte characters is not read as UTF-16', () => {
    for (const text of ['😀', '😀🎉', 'ok 👍', '🌍🚀✨', '✨', '☀']) {
      const encoded = encodeText(text, 'gb18030', false)!
      expect(decodeText(encoded), text).toEqual({ text, encoding: 'gb18030', bom: false })
    }
    // no NUL byte, so only the score tells: UTF-16 keeps its own emoji
    const utf16 = encodeText('中🎉🚀', 'utf-16le', false)
    expect(decodeText(utf16)).toEqual({ text: '中🎉🚀', encoding: 'utf-16le', bom: false })
  })

  it('a legacy encoding writes back the bytes it read', () => {
    for (const [encoding, text] of [
      ['gb18030', '中文文本，€ 和 ASCII。\r\n第二行'],
      ['big5', '繁體中文，第二行'],
      ['shift_jis', '日本語ｶﾀｶﾅ ＼'],
      ['euc-kr', '한국어 텍스트'],
      ['windows-1252', 'Œuvre – “quoted” €5'],
    ] as const) {
      const encoded = encodeText(text, encoding, false)!
      expect(encoded, encoding).not.toBeNull()
      const read = decodeTextAs(encoded, encoding)
      expect(read.text, encoding).toBe(text)
      expect(encodeText(read.text, encoding, false), encoding).toEqual(encoded)
    }
  })

  it('a character the encoding cannot hold makes encodeText return null', () => {
    expect(encodeText('한국어', 'windows-1252', false)).toBeNull()
    expect(encodeText('emoji 😀', 'shift_jis', false)).toBeNull()
    expect(encodeText('ΑΒΓ αβγ', 'big5', false)).not.toBeNull()
    expect(encodeText('😀', 'utf-8', false)).toEqual(new TextEncoder().encode('😀'))
  })

  it('GB18030 writes the characters only its four-byte forms hold', () => {
    expect([...encodeText('😀', 'gb18030', false)!]).toEqual([0x94, 0x39, 0xfc, 0x36])
    expect([...encodeText('�', 'gb18030', false)!]).toEqual([0x84, 0x31, 0xa4, 0x37])
    for (const text of ['À la carte 😀 中文', 'Āā \u{10ffff}']) {
      const encoded = encodeText(text, 'gb18030', false)
      expect(encoded, text).not.toBeNull()
      expect(decodeTextAs(encoded!, 'gb18030').text, text).toBe(text)
    }
  })

  it('decodeTextAs reads the bytes in the named encoding and never fails', () => {
    expect(decodeTextAs(bytes(0x63, 0x61, 0x66, 0xe9), 'windows-1252').text).toBe('café')
    expect(decodeTextAs(bytes(0x63, 0x61, 0x66, 0xe9), 'utf-8').text).toBe('caf\ufffd')
    expect(decodeTextAs(bytes(0xef, 0xbb, 0xbf, 0x41), 'utf-8')).toEqual({
      text: 'A',
      encoding: 'utf-8',
      bom: true,
    })
  })
})

describe("the shell's text module (docs/spec/conversions.md, Budgets)", () => {
  it('reads UTF-8 and UTF-16 with a BOM, and leaves every other encoding to text-legacy', () => {
    const utf8 = new TextEncoder().encode('héllo')
    expect(decodeUnicodeText(utf8)).toEqual({ text: 'héllo', encoding: 'utf-8', bom: false })
    const le = encodeUnicodeText('AB', 'utf-16le', true)
    expect(decodeUnicodeText(le)).toEqual(decodeText(le))
    expect(isUnicodeTextFile(new Uint8Array())).toBe(true)
    // legacy text and UTF-16 without a BOM: not for this module
    const cafe = bytes(0x63, 0x61, 0x66, 0xe9)
    expect(decodeUnicodeText(cafe)).toBeNull()
    expect(isUnicodeTextFile(cafe)).toBe(false)
    expect(decodeUnicodeText(encodeUnicodeText('name,城市', 'utf-16le', false))).toBeNull()
    // binary is refused by both
    expect(isUnicodeTextFile(bytes(0x00, 0x01, 0x02))).toBe(false)
  })
})

function langOf(encoding: string): string {
  return (
    Object.entries(LEGACY_ENCODING_BY_LANG).find(([, value]) => value === encoding)?.[0] ?? 'en'
  )
}
