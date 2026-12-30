// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  decodeTextAs,
  decodeText as decodeUnicodeText,
  encodeText as encodeUnicodeText,
  isTextFile as isUnicodeTextFile,
  LEGACY_ENCODING_BY_LANG,
  TEXT_ENCODING_LABELS,
  TEXT_ENCODINGS,
  type TextEncodingName,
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
    // both characters are everyday ones in GBK and in Big5
    const text = '东京,37\n'
    const encoded = encodeText(text, 'gb18030', false)!
    expect(detectLegacyEncoding(encoded, 'gb18030')).toBe('gb18030')
    expect(detectLegacyEncoding(encoded, 'big5')).toBe('big5')
    expect(decodeText(encoded, LEGACY_ENCODING_BY_LANG.zh)?.text).toBe(text)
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

  it('long Chinese, Japanese and Korean UTF-16 without a BOM is detected in both byte orders', () => {
    const texts = [
      '他一共说了三次：“今天天气很好，我们去公园吧。”她回答：“好啊——不过要早点回来……”\r\n',
      '　第一章　一九八四年の春、東京の人口はとても多いです。システムの設定を開きます。\r\n',
      '회의는 내일 오전 열 시에 시작합니다. 자료를 가져오세요.\n',
      '一二三',
    ]
    for (const line of texts)
      for (const text of [line, line.repeat(400), `name${line.repeat(400)}`])
        for (const encoding of ['utf-16le', 'utf-16be'] as const)
          expect(decodeText(encodeText(text, encoding, false)), `${encoding}: ${line}`).toEqual({
            text,
            encoding,
            bom: false,
          })
  })

  it('binary that is even in length and holds letters or Chinese is not read as UTF-16', () => {
    const strings = (text: string) =>
      Uint8Array.from([...new TextEncoder().encode(text.repeat(50))].concat(0, 0))
    expect(decodeText(strings('render\0update\0onclose\0value\0'))).toBeNull()
    expect(decodeText(strings('打开\0保存\0关闭文件\0'))).toBeNull()
    const gbk = encodeText('打开文件\0保存\0', 'gb18030', false)!
    expect(
      decodeText(Uint8Array.from({ length: 6000 }, (_, at) => gbk[at % gbk.length]!)),
    ).toBeNull()
    const letters = Uint8Array.from({ length: 4000 }, (_, at) => (at % 97 === 0 ? 1 : 0x61))
    expect(decodeText(letters)).toBeNull()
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

  it('every code an encoder of GBK, Big5, Shift-JIS or EUC-KR writes comes back unchanged', () => {
    const range = (from: number, to: number) =>
      Array.from({ length: to - from + 1 }, (_, index) => from + index)
    // the second codes of a character, which are only read: checked against iconv's GB18030,
    // CP932, CP949 and BIG5-HKSCS, and the WHATWG index rules, which take A27E and A2A1-A2A3
    // for the four box corners as CP950 does
    const readOnly: Partial<Record<TextEncodingName, (code: number) => boolean>> = {
      gb18030: (code) => code === 0x80 || code === 0xa3a0,
      big5: (code) =>
        [0xa2cc, 0xa2ce, ...range(0xa2a4, 0xa2a7), ...range(0xf9fa, 0xf9fd)].includes(code),
      shift_jis: (code) =>
        // NEC's copy of IBM's characters, then NEC's and IBM's copies of the standard's signs
        (code >= 0xed40 && code <= 0xeefc) ||
        [0x8790, 0x8791, 0x8792, 0x8795, 0x8796, 0x8797, 0x879a, 0x879b, 0x879c].includes(code) ||
        [...range(0xfa4a, 0xfa54), ...range(0xfa58, 0xfa5b)].includes(code),
      'euc-kr': () => false,
    }
    const leads = range(0x81, 0xfe)
    const trails = range(0x40, 0xfe).filter((trail) => trail !== 0x7f)
    const codes = [
      ...range(0x80, 0xff).map((byte) => [byte]),
      ...leads.flatMap((lead) => trails.map((trail) => [lead, trail])),
    ]
    const hex = (code: Iterable<number>) =>
      [...code].map((byte) => byte.toString(16).padStart(2, '0')).join('')
    for (const [encoding, isReadOnly] of Object.entries(readOnly)) {
      const name = encoding as TextEncodingName
      const wrong: string[] = []
      let written = 0
      for (const code of codes) {
        const { text } = decodeTextAs(Uint8Array.from(code), name)
        if ([...text].length !== 1 || text === '\ufffd') continue
        const back = hex(encodeText(text, name, false) ?? [])
        const kept = !isReadOnly(parseInt(hex(code), 16))
        if ((back === hex(code)) !== kept) wrong.push(`${text} ${hex(code)} ${back}`)
        if (kept) written++
      }
      expect(wrong, name).toEqual([])
      expect(written, name).toBeGreaterThan(8000)
    }
  })

  it('every encoding offered reads and writes back the text of its languages', () => {
    const texts: Partial<Record<TextEncodingName, string>> = {
      'windows-1250': 'Příliš žluťoučký kůň – „Zażółć gęślą jaźń”',
      'windows-1251': 'Привет, „мир“ – їжак № 5',
      'windows-1253': 'Άνοιγμα αρχείου – Καλημέρα',
      'windows-1254': 'İstanbul’da ığdır şöför',
      'windows-1255': 'שלום עולם – ₪5',
      'windows-1256': 'مرحبا بالعالم، گچ',
      'windows-1257': 'Ąžuolas, šķūnis, õhtu',
      // Vietnamese as the code page holds it: a tone mark is a character of its own
      'windows-1258': 'Đươ\u0300ng phô\u0301',
      'windows-874': 'สวัสดีชาวโลก',
      'iso-8859-2': 'Žluťoučký kůň, jaźń',
      'koi8-r': 'Привет, мир',
      'euc-jp': 'これは日本語、ｶﾅ',
    }
    for (const encoding of TEXT_ENCODINGS) {
      expect(TEXT_ENCODING_LABELS[encoding]).toBeTruthy()
      const text = texts[encoding] ?? 'plain'
      const encoded = encodeText(text, encoding, false)
      expect(encoded, encoding).not.toBeNull()
      expect(decodeTextAs(encoded!, encoding).text, encoding).toBe(text)
    }
    expect(Object.keys(texts).filter((name) => !TEXT_ENCODINGS.some((e) => e === name))).toEqual([])
  })

  it('a character the encoding cannot hold makes encodeText return null', () => {
    expect(encodeText('한국어', 'windows-1252', false)).toBeNull()
    expect(encodeText('emoji 😀', 'shift_jis', false)).toBeNull()
    expect(encodeText('ΑΒΓ αβγ', 'big5', false)).not.toBeNull()
    expect(encodeText('😀', 'utf-8', false)).toEqual(new TextEncoder().encode('😀'))
  })

  it('EUC-JP writes every rarer character it reads from three bytes', () => {
    let read = 0
    for (let row = 0xa1; row <= 0xfe; row++)
      for (let cell = 0xa1; cell <= 0xfe; cell++) {
        const { text } = decodeTextAs(bytes(0x8f, row, cell), 'euc-jp')
        if (text.includes('\ufffd')) continue
        read++
        const written = encodeText(text, 'euc-jp', false)
        // a character of the two-byte rows too is written in those
        expect(written && decodeTextAs(written, 'euc-jp').text).toBe(text)
      }
    expect(read).toBeGreaterThan(5000)
    expect(encodeText('丂', 'euc-jp', false)).toEqual(bytes(0x8f, 0xb0, 0xa1))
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
    expect(decodeTextAs(bytes(0x63, 0x61, 0x66, 0xe9), 'utf-8')).toEqual({
      text: 'caf\ufffd',
      encoding: 'utf-8',
      bom: false,
      lossy: true,
    })
    // a U+FFFD the file itself holds loses nothing
    expect(decodeTextAs(bytes(0xef, 0xbf, 0xbd), 'utf-8').lossy).toBeUndefined()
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
