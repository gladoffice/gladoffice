// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { maySeeThrough } from './picture-header-size'

const url = (type: string, ...parts: (string | number[])[]) =>
  `data:image/${type};base64,${btoa(parts.map((p) => (typeof p === 'string' ? p : String.fromCharCode(...p))).join(''))}`

const png = (colourType: number, ...chunks: string[]) =>
  url(
    'png',
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13],
    'IHDR',
    [0, 0, 0, 1, 0, 0, 0, 1, 8, colourType, 0, 0, 0, 0, 0, 0, 0],
    ...chunks.flatMap((name) => [[0, 0, 0, 2], name, [9, 9, 0, 0, 0, 0]]),
  )
const webp = (kind: string, ...rest: number[]) =>
  url('webp', 'RIFF', [0, 0, 0, 0], 'WEBP', kind, [10, 0, 0, 0], rest)
const gif = (packed: number) =>
  url(
    'gif',
    'GIF89a',
    [1, 0, 1, 0, 0x80, 0, 0, 0, 0, 0, 255, 255, 255],
    [0x21, 0xfe, 2, 65, 66, 0],
    [0x21, 0xf9, 4, packed, 0, 0, 0, 0, 0x2c],
  )

it('maySeeThrough reads whether a picture stores transparency from its header', () => {
  const see = [
    png(6),
    png(4),
    png(3, 'PLTE', 'tRNS', 'IDAT'),
    // more metadata before tRNS than is read
    png(3, 'PLTE', ...Array<string>(20_000).fill('tEXt'), 'tRNS', 'IDAT'),
    webp('VP8X', 0x10, 0, 0, 0),
    webp('VP8L', 0x2f, 0, 0, 0, 0x10),
    gif(1),
    'data:image/svg+xml;utf8,<svg/>',
  ]
  expect(see.map(maySeeThrough)).toEqual(see.map(() => true))
  const opaque = [
    png(2),
    png(3, 'PLTE', 'IDAT', 'tRNS'),
    webp('VP8X', 0, 0, 0, 0),
    webp('VP8L', 0x2f, 0, 0, 0, 0),
    webp('VP8 ', 0x10, 0x10, 0x10, 0x10, 0x10),
    gif(0),
    url('jpeg', [0xff, 0xd8, 0xff]),
    'https://example.com/a.png',
    '',
  ]
  expect(opaque.map(maySeeThrough)).toEqual(opaque.map(() => false))
})
