// SPDX-License-Identifier: Apache-2.0
// A full rewrite by PDFium lists only the objects it wrote: an object dropped
// by an edit (a replaced content stream) leaves a hole in the numbering, and the
// cross-reference table skips it ("0 8", then "9 45"). Poppler, and so most Linux
// viewers, calls such a table broken and rebuilds it from a scan of the file;
// Acrobat repairs it and then asks to save on close. Listing the holes as free
// objects makes the table complete again without touching anything else.

const td = new TextDecoder('latin1');
const te = new TextEncoder();

/**
 * Fill the holes of the only cross-reference table of a fully rewritten file
 * with free entries. Incremental updates (a trailer with /Prev), cross-reference
 * streams and anything unexpected are returned unchanged.
 */
export function closeXrefGaps(bytes: Uint8Array): Uint8Array {
  const tail = td.decode(bytes.subarray(Math.max(0, bytes.length - 1024)));
  const sx = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(tail);
  if (!sx) return bytes;
  const start = Number(sx[1]);
  if (start <= 0 || start >= bytes.length) return bytes;
  const rest = td.decode(bytes.subarray(start));
  if (!rest.startsWith('xref')) return bytes;
  const trailerAt = rest.indexOf('trailer');
  if (trailerAt < 0) return bytes;
  const trailer = rest.slice(trailerAt, rest.indexOf('startxref', trailerAt));
  if (/\/Prev\b/.test(trailer)) return bytes;
  const sizeMatch = /\/Size\s+(\d+)/.exec(trailer);
  if (!sizeMatch) return bytes;
  const size = Number(sizeMatch[1]);

  // Subsection headers, then 20-byte entries ("oooooooooo ggggg n" + EOL).
  const entries = new Map<number, string>();
  let pos = 4;
  const table = rest.slice(0, trailerAt);
  for (;;) {
    const header = /^\s*(\d+)\s+(\d+)[ \t]*\r?\n/.exec(table.slice(pos));
    if (!header) break;
    pos += header[0].length;
    const first = Number(header[1]);
    const count = Number(header[2]);
    for (let i = 0; i < count; i++) {
      const entry = /^(\d{10}) (\d{5}) ([nf])/.exec(table.slice(pos, pos + 20));
      if (!entry) return bytes;
      entries.set(first + i, `${entry[1]} ${entry[2]} ${entry[3]}`);
      pos += 20;
    }
  }
  if (!/^\s*$/.test(table.slice(pos))) return bytes;
  const missing: number[] = [];
  for (let n = 1; n < size; n++) if (!entries.has(n)) missing.push(n);
  if (missing.length === 0 || !entries.has(0)) return bytes;

  // Holes join the free list: 0 -> first hole -> ... -> 0.
  const pad = (n: number) => String(n).padStart(10, '0');
  const lines: string[] = [];
  // a hole's place in the free list, looked up once per object number
  const holes = new Map(missing.map((n, index) => [n, index]));
  for (let n = 0; n < size; n++) {
    const hole = holes.get(n) ?? -1;
    if (n === 0) lines.push(`${pad(missing[0]!)} 65535 f`);
    else if (hole >= 0) lines.push(`${pad(missing[hole + 1] ?? 0)} 00001 f`);
    else lines.push(entries.get(n)!);
  }
  const rebuilt = `xref\r\n0 ${size}\r\n${lines.map((l) => `${l}\r\n`).join('')}`;
  const head = bytes.subarray(0, start);
  // One character per byte in this decoding, so string offsets are byte offsets.
  const after = bytes.subarray(start + trailerAt);
  const out = new Uint8Array(head.length + rebuilt.length + after.length);
  out.set(head, 0);
  out.set(te.encode(rebuilt), head.length);
  out.set(after, head.length + rebuilt.length);
  return out;
}
