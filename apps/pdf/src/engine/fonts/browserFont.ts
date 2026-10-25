// SPDX-License-Identifier: Apache-2.0
/** Repair PDF subsets that omit the OS/2 table required by browser sanitizers.
 * Only the browser's copy is changed; glyphs, advances and saved PDF bytes stay intact.
 * Layout: https://learn.microsoft.com/en-us/typography/opentype/spec/os2
 * Checksums: https://learn.microsoft.com/en-us/typography/opentype/spec/otff
 */
export function browserFont(bytes: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
  if (bytes.length < 12) return bytes;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const signature = v.getUint32(0);
  if (![0x00010000, 0x74727565, 0x4f54544f].includes(signature)) return bytes;
  const count = v.getUint16(4);
  if (!count || count > 256 || 12 + count * 16 > bytes.length) return bytes;
  const tables = new Map<string, Uint8Array>();
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16;
    const tag = String.fromCharCode(...bytes.subarray(at, at + 4));
    const start = v.getUint32(at + 8),
      length = v.getUint32(at + 12);
    if (start < 12 + count * 16 || start + length > bytes.length || tables.has(tag)) return bytes;
    tables.set(tag, bytes.slice(start, start + length));
  }
  if (tables.has('OS/2')) return bytes;
  const head = tables.get('head'),
    hhea = tables.get('hhea');
  if (!head || head.length < 54 || !hhea || hhea.length < 36) return bytes;
  const h = new DataView(head.buffer),
    hh = new DataView(hhea.buffer);
  const em = h.getUint16(18),
    style = h.getUint16(44);
  if (em < 16 || em > 16384) return bytes;
  const os2 = new Uint8Array(96),
    o = new DataView(os2.buffer);
  o.setUint16(0, 4);
  o.setInt16(2, Math.round(em / 2));
  o.setUint16(4, style & 1 ? 700 : 400);
  o.setUint16(6, 5);
  for (const at of [10, 12, 18, 20]) o.setInt16(at, Math.round(em * 0.65));
  o.setInt16(16, Math.round(em * 0.075));
  o.setInt16(24, Math.round(em * 0.35));
  o.setInt16(26, Math.max(1, Math.round(em * 0.05)));
  o.setInt16(28, Math.round(em * 0.3));
  os2.set([0x4f, 0x54, 0x50, 0x44], 58);
  o.setUint16(62, (style & 1 ? 32 : 0) | (style & 2 ? 1 : 0) | (style & 3 ? 0 : 64));
  o.setUint16(66, 0xffff);
  o.setInt16(68, hh.getInt16(4));
  o.setInt16(70, hh.getInt16(6));
  o.setInt16(72, hh.getInt16(8));
  o.setUint16(74, Math.max(0, hh.getInt16(4), h.getInt16(42)));
  o.setUint16(76, Math.max(0, -hh.getInt16(6), -h.getInt16(38)));
  o.setInt16(86, Math.round(em * 0.5));
  o.setInt16(88, Math.round(em * 0.7));
  o.setUint16(92, 32);
  o.setUint16(94, 1);
  tables.set('OS/2', os2);
  h.setUint32(8, 0);
  const entries = [...tables].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const n = entries.length,
    selector = Math.floor(Math.log2(n));
  let at = 12 + n * 16;
  const out = new Uint8Array(at + entries.reduce((sum, [, b]) => sum + align4(b.length), 0));
  const result = new DataView(out.buffer);
  result.setUint32(0, signature);
  result.setUint16(4, n);
  result.setUint16(6, 16 * 2 ** selector);
  result.setUint16(8, selector);
  result.setUint16(10, n * 16 - 16 * 2 ** selector);
  let headOffset = 0;
  entries.forEach(([tag, data], i) => {
    const slot = 12 + i * 16;
    out.set(
      [...tag].map((c) => c.charCodeAt(0)),
      slot,
    );
    result.setUint32(slot + 4, checksum(data));
    result.setUint32(slot + 8, at);
    result.setUint32(slot + 12, data.length);
    out.set(data, at);
    if (tag === 'head') headOffset = at;
    at += align4(data.length);
  });
  result.setUint32(headOffset + 8, (0xb1b0afba - checksum(out)) >>> 0);
  return out;
}

const align4 = (n: number) => (n + 3) & ~3;
function checksum(bytes: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < bytes.length; i += 4) {
    sum =
      (sum +
        ((bytes[i] ?? 0) * 0x1000000 +
          ((bytes[i + 1] ?? 0) << 16) +
          ((bytes[i + 2] ?? 0) << 8) +
          (bytes[i + 3] ?? 0))) >>>
      0;
  }
  return sum;
}
