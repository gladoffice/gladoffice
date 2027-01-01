// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  contactText,
  fitsQr,
  qrLevels,
  qrReader,
  qrShape,
  qrSvg,
  readQrText,
  webAddress,
  wifiText,
  type Contact,
  type Picture,
  type ReadQr,
} from '../../src/qr'

let read: ReadQr
beforeAll(async () => {
  const wasm = createRequire(import.meta.url).resolve('zxing-wasm/reader/zxing_reader.wasm')
  read = await qrReader(new Uint8Array(readFileSync(wasm)).buffer)
})

interface Look {
  /** px a module */
  scale?: number
  /** degrees */
  turned?: number
  inverted?: boolean
  /** ± grey levels */
  noise?: number
}
/** a picture of these codes, one beside the other, on grey */
function picture(
  texts: string[],
  { scale = 6, turned = 0, inverted, noise = 0 }: Look = {},
): Picture {
  const codes = texts.map((text) => {
    const { size, path } = qrShape(text)
    const dark = new Set([...path.matchAll(/M(\d+) (\d+)/g)].map(([, x, y]) => `${x} ${y}`))
    return { size, dark }
  })
  const cell = Math.ceil(Math.max(...codes.map(({ size }) => size)) * scale * 1.5)
  const [width, height] = [cell * codes.length, cell]
  const data = new Uint8ClampedArray(width * height * 4).fill(255)
  const angle = (turned * Math.PI) / 180
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const { size, dark } = codes[Math.floor(x / cell)]!
      const [u, v] = [(x % cell) - cell / 2, y - cell / 2]
      const column = Math.floor((u * Math.cos(angle) + v * Math.sin(angle)) / scale + size / 2)
      const row = Math.floor((v * Math.cos(angle) - u * Math.sin(angle)) / scale + size / 2)
      const inside = column >= 0 && row >= 0 && column < size && row < size
      const light = inside ? dark.has(`${column} ${row}`) === !!inverted : undefined
      const grey = light === undefined ? (inverted ? 20 : 170) : light ? 255 : 0
      data.fill(grey + (random() - 0.5) * 2 * noise, (y * width + x) * 4, (y * width + x) * 4 + 3)
    }
  return { data, width, height }
}

describe('QR codes made', () => {
  it.each([
    'https://example.com/a?b=1',
    '今天下午三点在图书馆门口见面',
    '東京駅の北口で待っています。',
    'Grüße à tous 👋',
  ])('%s reads back as it was written, at every level', async (text) => {
    for (const level of qrLevels) {
      const { size } = qrShape(text, level)
      expect(size).toBeGreaterThanOrEqual(29)
    }
    expect(await read(picture([text]))).toEqual([text])
  })

  it('a higher level makes a code that is no smaller, and holds less', () => {
    const text = 'x'.repeat(200)
    const sizes = qrLevels.map((level) => qrShape(text, level).size)
    expect(sizes).toEqual([...sizes].sort((a, b) => a - b))
    for (const [level, bytes] of [
      ['L', 2953],
      ['M', 2331],
      ['Q', 1663],
      ['H', 1273],
    ] as const) {
      expect(fitsQr('x'.repeat(bytes), level)).toBe(true)
      expect(fitsQr('x'.repeat(bytes + 1), level)).toBe(false)
      expect(() => qrShape('x'.repeat(bytes), level)).not.toThrow()
      expect(() => qrShape('x'.repeat(bytes + 1), level)).toThrow()
    }
  })

  it('the SVG file has the margin, the colours and no markup of theirs', () => {
    const svg = qrSvg('hello')
    expect(svg).toContain('viewBox="0 0 29 29"')
    expect(svg).toContain('fill="#ffffff"')
    expect(svg).toContain('fill="#000000"')
    expect(qrSvg('hello', { margin: 2, color: '"><script>' })).not.toContain('<script>')
  })
})

describe('QR codes read', () => {
  const text = 'https://example.com/你好'
  it.each([
    ['turned', { turned: 33 }],
    ['upside down', { turned: 180 }],
    ['light on dark', { inverted: true }],
    ['light on dark and turned', { inverted: true, turned: 20 }],
    ['small', { scale: 3 }],
    ['grainy', { scale: 8, noise: 130 }],
  ] satisfies [string, Look][])('a code that is %s', async (_, look) => {
    expect(await read(picture([text], look))).toEqual([text])
  })

  it('every code of a picture', async () => {
    const texts = ['one', 'zwei', '三']
    expect((await read(picture(texts))).sort()).toEqual([...texts].sort())
  })

  it('nothing in a picture without one', async () => {
    const grey = new Uint8ClampedArray(300 * 200 * 4).fill(200)
    expect(await read({ data: grey, width: 300, height: 200 })).toEqual([])
    expect(await read({ data: grey.slice(0, 16), width: 2, height: 2 })).toEqual([])
  })
})

describe('Wi-Fi codes', () => {
  it('a network comes back as it was, its marks too', () => {
    const wifi = {
      name: 'Café; 5G',
      password: 'a\\b:c,d"n',
      security: 'WPA',
      hidden: true,
    } as const
    expect(wifiText(wifi)).toBe('WIFI:T:WPA;S:Café\\; 5G;P:a\\\\b\\:c\\,d\\"n;H:true;;')
    expect(readQrText(wifiText(wifi))).toEqual({ kind: 'wifi', ...wifi })
  })
  it('an open network has no password', () => {
    const wifi = {
      name: 'Guests',
      password: 'left over',
      security: 'nopass',
      hidden: false,
    } as const
    expect(wifiText(wifi)).toBe('WIFI:T:nopass;S:Guests;;')
    expect(readQrText('WIFI:S:Guests;;')).toEqual({ kind: 'wifi', ...wifi, password: '' })
  })
  it('the fields in another order, and WPA3', () => {
    expect(readQrText('wifi:S:Home;P:secret;T:SAE;;')).toMatchObject({
      name: 'Home',
      password: 'secret',
      security: 'WPA',
    })
  })
  it('without a name it is only text', () => {
    expect(readQrText('WIFI:T:WPA;;')).toEqual({ kind: 'text' })
  })
})

describe('contact codes', () => {
  const empty: Contact = {
    firstName: '',
    lastName: '',
    phone: '',
    email: '',
    organization: '',
    website: '',
  }
  const fields = (text: string) => {
    const read = readQrText(text)
    return read.kind === 'contact' ? read.fields.map(({ field, value }) => [field, value]) : read
  }

  it('a contact comes back in fields', () => {
    const text = contactText({
      firstName: 'Ana',
      lastName: 'Müller',
      phone: '+49 30 123456',
      email: 'ana@example.com',
      organization: 'Glass; Stone, Ltd',
      website: 'https://example.com/?a=1;b=2',
    })
    expect(text).toContain('\r\nFN:Ana Müller\r\n')
    expect(fields(text)).toEqual([
      ['name', 'Ana Müller'],
      ['organization', 'Glass; Stone, Ltd'],
      ['phone', '+49 30 123456'],
      ['email', 'ana@example.com'],
      ['website', 'https://example.com/?a=1;b=2'],
    ])
  })
  it('Chinese and Japanese names have the family name first', () => {
    expect(contactText({ ...empty, firstName: '小明', lastName: '王' })).toContain('FN:王小明')
  })
  it('what is empty is left out', () => {
    expect(contactText({ ...empty, organization: 'Example' })).toBe(
      'BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Example\r\nORG:Example\r\nEND:VCARD',
    )
  })
  it('vCard 2.1 with quoted letters, folded lines and grouped fields', () => {
    const text = [
      'BEGIN:VCARD',
      'VERSION:2.1',
      'N;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:=E7=8E=8B;=E5=B0=8F=',
      '=E6=98=8E;;;',
      'item1.TEL;WORK;VOICE:+86 10 1234',
      'ADR;TYPE=home:;;1 Main Street;Springfield;;12345;',
      'NOTE:first line\\nsecond',
      ' line',
      'PHOTO;ENCODING=b:AAAA',
      'END:VCARD',
    ].join('\n')
    expect(fields(text)).toEqual([
      ['name', '王小明'],
      ['phone', '+86 10 1234'],
      ['address', '1 Main Street, Springfield, 12345'],
      ['note', 'first line\nsecondline'],
    ])
  })
  it('a value that ends with an equals sign is whole', () => {
    const website = 'https://example.org/?id=YQ=='
    const text = contactText({ ...empty, firstName: 'Ada', website })
    expect(fields(text)).toContainEqual(['website', website])
    expect(fields(`BEGIN:VCARD\nURL:${website}\nEND:VCARD`)).toEqual([['website', website]])
  })
  it('MECARD', () => {
    expect(fields('MECARD:N:Sato,Yuki;TEL:0312345678;URL:https\\://example.com;;')).toEqual([
      ['name', 'Yuki Sato'],
      ['phone', '0312345678'],
      ['website', 'https://example.com'],
    ])
  })
})

describe('web addresses', () => {
  it('the host is where the address leads', () => {
    expect(readQrText('https://bank.example@evil.test/bank.example')).toEqual({
      kind: 'link',
      url: 'https://bank.example@evil.test/bank.example',
      host: 'evil.test',
    })
    // letters of another alphabet that look like ours show as what they are
    expect(webAddress('https://аpple.com')?.host).toBe('xn--pple-43d.com')
    expect(webAddress('www.example.com/a')).toEqual({
      url: 'https://www.example.com/a',
      host: 'www.example.com',
    })
  })
  it.each(['javascript:alert(1)', 'see https://example.com', 'https://', 'mailto:a@b.c', 'hello'])(
    '%s is no link',
    (text) => expect(readQrText(text)).toEqual({ kind: 'text' }),
  )
})
