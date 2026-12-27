// SPDX-License-Identifier: Apache-2.0
// A full rewrite by PDFium lists only the objects it wrote: an object dropped
// by an edit (a replaced content stream) leaves a hole in the numbering, and the
// cross-reference table skips it ("0 8", then "9 45"). Poppler, and so most Linux
// viewers, calls such a table broken and rebuilds it from a scan of the file;
// Acrobat repairs it and then asks to save on close. Listing the holes as free
// objects makes the table complete again without touching anything else.

import { concatBytes } from '../text/pdfdoc/bytes';

const td = new TextDecoder('latin1');
const te = new TextEncoder();

/** Whether the newest cross-reference is a stream or, as Word writes it, names one. */
export function hasPackedObjects(bytes: Uint8Array): boolean {
  const tail = td.decode(bytes.subarray(-1024));
  const start = /startxref\s+(\d+)\s(?![^]*startxref)/.exec(tail);
  if (!start) return false;
  if (/\/XRefStm\s+\d/.test(tail)) return true;
  const at = Number(start[1]);
  return /^\s*\d+\s+\d+\s+obj\b/.test(td.decode(bytes.subarray(at, at + 32)));
}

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

/** The trailer names an Info dictionary that is not in the file. */
export function lacksInfo(bytes: Uint8Array): boolean {
  const info = /\/Info (\d+) /.exec(td.decode(bytes.subarray(-1024)))?.[1];
  return !!info && !td.decode(bytes).includes(`\n${info} 0 obj`);
}

/**
 * PDFium writes the Info dictionary it made for a file that had none, but does not name it in
 * the trailer, so no reader finds it. `firstKey` gives its first entry in name order, PDFium's
 * own; without one there is no Info. A full save or an appended revision, classic or stream.
 */
export function linkInfo(bytes: Uint8Array, firstKey: () => string | undefined): Uint8Array {
  const tail = td.decode(bytes.subarray(Math.max(0, bytes.length - 1024)));
  const start = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(tail)?.[1]);
  const key = !start || /\/Info\b/.test(tail) ? undefined : firstKey();
  if (!key) return bytes;
  const src = td.decode(bytes);
  // a cross-reference stream's own dictionary is its trailer
  const trailer = src.startsWith('xref', start) ? src.indexOf('trailer', start) : start;
  const at = src.indexOf('<<', trailer) + 2;
  // the last one: PDFium numbers a new object after every other
  let info: RegExpExecArray | null = null;
  for (let from = start; !info && from > 0;) {
    from = src.lastIndexOf(`<</${key}`, from - 1);
    if (from > 0) info = /(\d+) 0 obj\s*$/.exec(src.slice(Math.max(0, from - 32), from));
  }
  if (!info || trailer < 0 || at < 2 || /\/Info\b/.test(src.slice(at))) return bytes;
  return concatBytes([
    bytes.subarray(0, at),
    te.encode(`/Info ${info[1]} 0 R `),
    bytes.subarray(at),
  ]);
}
