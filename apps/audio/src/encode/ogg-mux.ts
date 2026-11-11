// SPDX-License-Identifier: Apache-2.0
/**
 * Ogg pages (RFC 3533) holding Opus, channel mapping family 0 (RFC 7845): the music
 * editor's muxer (apps/music/src/ogg-mux.ts) with the channel count as a parameter.
 */
export interface OpusPacket {
  data: Uint8Array
  samples: number
}

export function oggCrc(bytes: Uint8Array): number {
  let crc = 0
  for (const byte of bytes) {
    crc ^= byte << 24
    for (let bit = 0; bit < 8; bit++) crc = (crc << 1) ^ (crc & 0x80000000 ? 0x04c11db7 : 0)
  }
  return crc >>> 0
}

export function muxOpus(
  packets: OpusPacket[],
  preSkip: number,
  frames: number,
  channels: number,
): Uint8Array {
  const pages: Uint8Array[] = []
  let sequence = 0
  function packet(data: Uint8Array, granule: number, flags = 0): void {
    const laces = Array.from({ length: Math.floor(data.length / 255) + 1 }, (_, i) =>
      Math.min(255, data.length - i * 255),
    )
    let offset = 0
    for (let start = 0; start < laces.length; start += 255) {
      const segments = laces.slice(start, start + 255)
      const size = segments.reduce((a, b) => a + b, 0)
      const last = start + segments.length === laces.length
      const page = new Uint8Array(27 + segments.length + size)
      const view = new DataView(page.buffer)
      page.set(new TextEncoder().encode('OggS'))
      page[5] = (start ? 1 : flags & 2) | (last ? flags & 4 : 0)
      view.setBigUint64(6, last ? BigInt(granule) : 0xffffffffffffffffn, true)
      view.setUint32(14, 0x474c4144, true)
      view.setUint32(18, sequence++, true)
      page[26] = segments.length
      page.set(segments, 27)
      page.set(data.subarray(offset, offset + size), 27 + segments.length)
      view.setUint32(22, oggCrc(page), true)
      pages.push(page)
      offset += size
    }
  }
  const head = new Uint8Array(19)
  head.set(new TextEncoder().encode('OpusHead'))
  head[8] = 1
  head[9] = channels
  const view = new DataView(head.buffer)
  view.setUint16(10, preSkip, true)
  view.setUint32(12, 48000, true)
  packet(head, 0, 2)
  const vendor = new TextEncoder().encode('GladOffice')
  const tags = new Uint8Array(16 + vendor.length)
  tags.set(new TextEncoder().encode('OpusTags'))
  new DataView(tags.buffer).setUint32(8, vendor.length, true)
  tags.set(vendor, 12)
  packet(tags, 0)
  let granule = 0
  packets.forEach((entry, i) => {
    granule += entry.samples
    const last = i === packets.length - 1
    packet(entry.data, last ? preSkip + frames : granule, last ? 4 : 0)
  })
  const result = new Uint8Array(pages.reduce((n, page) => n + page.length, 0))
  let at = 0
  for (const page of pages) {
    result.set(page, at)
    at += page.length
  }
  return result
}
