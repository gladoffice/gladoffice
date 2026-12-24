// SPDX-License-Identifier: Apache-2.0
// Which encoding a file without a BOM is read in (docs/spec/conversions.md, Text encodings):
// a table of everyday files per language, not one file per past fault.
import { describe, expect, it } from 'vitest'
import { decodeText, encodeText } from '../src/text-legacy'
import type { LegacyEncodingName } from '../src/text'

const HINTS = [undefined, 'gb18030', 'big5', 'shift_jis', 'euc-kr'] as const

/** The bytes of a single-byte code page, those GladOffice does not offer included. */
function singleByte(text: string, codePage: string): Uint8Array {
  const table = new Map<string, number>()
  for (let byte = 0; byte < 256; byte++)
    table.set(new TextDecoder(codePage).decode(new Uint8Array([byte])), byte)
  return Uint8Array.from(text, (character) => {
    const byte = table.get(character)
    if (byte === undefined) throw new Error(`${character} is not in ${codePage}`)
    return byte
  })
}

/** One list of words or sentences as the files people keep them in. */
function shapes(lines: readonly string[]): string[] {
  return [
    lines[0]!,
    `${lines[0]}\r\n`,
    `${lines.join('\n')}\n`,
    lines.map((line, index) => `${index + 1};${line};x`).join('\r\n'),
    lines.map((line, index) => `${index + 1};'${line}';'x'`).join('\n'),
    `var t={${lines.map((line, index) => `'k${index}':'${line}'`).join(',')}};\n`,
    lines.map((line) => `INSERT INTO t VALUES('${line}','x');`).join('\n'),
    `<p>${lines.join('&nbsp;&amp;&nbsp;')}</p>`,
    Array.from({ length: 40 }, () => lines.join(' ')).join('\n'),
  ]
}

const WESTERN = {
  German: [
    'Kühlschränke online öffnen, ohne Upload',
    'Österreich',
    'Müller, Köln',
    'Größe und Übernahme',
  ],
  French: [
    'Forme d’onde avec zoom',
    'L’exportation écrit les formes',
    'Hélène, Besançon',
    'À bientôt',
  ],
  Spanish: ['¿Puedo abrir un MIDI?', '¡Hola!', 'Peña, Cádiz', 'mañana por la mañana'],
  Portuguese: ['São Paulo', 'Informação e coração', 'Brasília, Belém', 'Você não está só'],
  Italian: ['Perché la città è così', 'File › Esporta PDF', '1440 × 1024 px', 'Più caffè'],
  Dutch: ['Bestand › Document controleren… laat zien', 'België', 'één café', 'reünie'],
  Swedish: ['Åsa åker till Malmö på lördag', 'Ärende', 'Göteborg', 'Hör av dig'],
  English: ['It’s “quoted” – naïve', 'don’t', '50 °C ± 2', '© 2026 Café'],
}

const EAST_ASIAN: Record<string, [LegacyEncodingName, string[]]> = {
  'Simplified Chinese': [
    'gb18030',
    ['打开文件，不上传任何内容。', '北京市', '张三', '他说：“今天天气很好……”'],
  ],
  'Traditional Chinese': [
    'big5',
    ['開啟檔案，不上傳任何內容。', '臺北市', '陳先生', '會議明天上午十點開始'],
  ],
  Japanese: [
    'shift_jis',
    ['他のアプリと連携', '東京都千代田区', '会議資料', 'システムの設定を開きます。'],
  ],
  Korean: ['euc-kr', ['파일을 열고 저장합니다.', '서울특별시', '김민수', '포르투갈과 핀란드']],
}

// GladOffice has no Central European, Cyrillic or Greek code page. Western keeps every byte
// and every ASCII sign, so such a CSV keeps its columns; an East Asian reading would not.
const OTHER = {
  Czech: ['windows-1250', ['Příliš žluťoučký kůň', 'Česká republika', 'Plzeň', 'Otevřít soubor']],
  Polish: ['windows-1250', ['Otwórz w przeglądarce', 'Włochy', 'Słowacja', 'Zażółć gęślą jaźń']],
  Russian: ['windows-1251', ['Открыть файл в браузере', 'Москва', 'Привет', 'Имя и адрес']],
  Greek: ['windows-1253', ['Άνοιγμα αρχείου', 'Αθήνα', 'Καλημέρα σας', 'Όνομα πελάτη']],
} as const

/** Every shape at an even and an odd length, with every UI language's preference. */
function reads(bytes: (text: string) => Uint8Array, lines: readonly string[], encoding: string) {
  for (const shape of shapes(lines))
    for (const text of [shape, `\n${shape}`])
      for (const hint of HINTS)
        expect(decodeText(bytes(text), hint)?.encoding, `${hint}: ${text}`).toBe(encoding)
}

describe('the encoding of a file without a BOM', () => {
  it.each(Object.entries(WESTERN))('%s files open as Western', (_language, lines) => {
    reads((text) => encodeText(text, 'windows-1252', false)!, lines, 'windows-1252')
  })

  it.each(Object.entries(EAST_ASIAN))(
    '%s files open in their own encoding, whatever the UI language',
    (_language, [encoding, lines]) => {
      reads((text) => encodeText(text, encoding, false)!, lines, encoding)
    },
  )

  it.each(Object.entries(OTHER))(
    '%s files open as Western, never as East Asian text',
    (_language, [codePage, lines]) => {
      reads((text) => singleByte(text, codePage), lines, 'windows-1252')
    },
  )

  it('small Western files with quotes and & keep their encoding', () => {
    const files = [
      "L'été dernier, l'hôtel n'était pas ouvert. J'ai essayé d'appeler, mais l'accueil n'a pas répondu.\r\n",
      "l'école\r\nl'église\r\nl'hôpital\r\nl'hôtel\r\nd'été\r\nl'âge\r\n",
      "INSERT INTO clients VALUES(1,'Hélène','Orléans','06');\nINSERT INTO clients VALUES(2,'Zoé','Besançon','25');\n",
      "INSERT INTO t VALUES('Núñez','León','ES'),('Peña','Cádiz','ES'),('Ibáñez','Jaén','ES');\n",
      "id;'Name';'Ort'\n1;'Müller';'Köln'\n2;'Jäger';'Lübeck'\n3;'Bäcker';'Fürth'\n",
      '<p>Café&nbsp;:&nbsp;ouvert&nbsp;!</p><p>Tél.&nbsp;:&nbsp;01&nbsp;02&nbsp;03&nbsp;04</p>\n',
      "<?php\nreturn ['é'=>'e','è'=>'e','ê'=>'e','à'=>'a','ç'=>'c','ù'=>'u','ô'=>'o'];\n",
      "var t={'ok':'Größe','no':'Übernahme','up':'Änderung','x':'schließen'};\n",
      "cidades=['São Paulo','Brasília','Goiânia','Belém','Maceió']\n",
    ]
    for (const file of files)
      for (const text of [file, `\n${file}`])
        for (const hint of HINTS)
          expect(decodeText(encodeText(text, 'windows-1252', false)!, hint)?.text).toBe(text)
  })

  it('a UTF-8 file cut inside a character stays UTF-8', () => {
    for (const text of [
      '打开文件，不上传任何内容。',
      'Открыть файл в браузере',
      'Größe und Übernahme é',
    ]) {
      const bytes = new TextEncoder().encode(`${text}\n${text}\n${text}`)
      for (const hint of HINTS)
        expect(decodeText(bytes.subarray(0, -1), hint)?.encoding, text).toBe('utf-8')
    }
  })
})
