// SPDX-License-Identifier: Apache-2.0
/** A 1 x 1 PNG of one colour, in plain bytes: no Node Buffer or zlib, so it also runs in a browser */
export function rgbPng(rgb: number[]): Uint8Array {
  const crc32 = (bytes: number[]) => {
    let crc = 0xffffffff
    for (const byte of bytes) {
      crc ^= byte
      for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1
    }
    return (crc ^ 0xffffffff) >>> 0
  }
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
  const chunk = (type: string, data: number[]) => {
    const body = [...type].map((c) => c.charCodeAt(0)).concat(data)
    return [...u32(data.length), ...body, ...u32(crc32(body))]
  }
  const ihdr = [...u32(1), ...u32(1), 8 /* bit depth */, 2 /* color type: RGB */, 0, 0, 0]
  // one scanline (filter byte + RGB) as a stored deflate block in a zlib stream
  const raw = [0, ...rgb]
  let a = 1
  let b = 0
  for (const byte of raw) {
    a = (a + byte) % 65521
    b = (b + a) % 65521
  }
  const idat = [0x78, 0x01, 1, raw.length, 0, ~raw.length & 255, 255, ...raw, ...u32((b << 16) | a)]
  return new Uint8Array([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    ...chunk('IHDR', ihdr),
    ...chunk('IDAT', idat),
    ...chunk('IEND', []),
  ])
}
