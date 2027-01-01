// SPDX-License-Identifier: MIT
// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
// Modified by GladOffice.

/** `text` cut into runs the probed codes spell (with their codes) and runs they cannot (codes null). */
export function splitByProbedCodes(
  codes: Map<string, number>,
  text: string,
): Array<{ text: string; codes: number[] | null }> {
  let longest = 1;
  for (const key of codes.keys()) longest = Math.max(longest, key.length);
  const out: Array<{ text: string; codes: number[] | null }> = [];
  for (let i = 0; i < text.length;) {
    let len = Math.min(longest, text.length - i);
    let code: number | undefined;
    for (; len > 0; len--) {
      code = codes.get(text.slice(i, i + len));
      if (code !== undefined) break;
    }
    const piece =
      code === undefined ? String.fromCodePoint(text.codePointAt(i)!) : text.slice(i, i + len);
    const last = out[out.length - 1];
    if (last && (last.codes === null) === (code === undefined)) {
      last.text += piece;
      if (code !== undefined) last.codes!.push(code);
    } else {
      out.push({ text: piece, codes: code === undefined ? null : [code] });
    }
    i += piece.length;
  }
  return out;
}

/** Charcodes spelling `text` in `font`, longest probed sequence first (ligatures), or null. */
export function composeProbedCharcodes(codes: Map<string, number>, text: string): number[] | null {
  let longest = 1;
  for (const key of codes.keys()) longest = Math.max(longest, key.length);
  const out: number[] = [];
  for (let i = 0; i < text.length;) {
    let len = Math.min(longest, text.length - i);
    for (; len > 0; len--) {
      const code = codes.get(text.slice(i, i + len));
      if (code === undefined) continue;
      out.push(code);
      break;
    }
    if (len === 0) return null;
    i += len;
  }
  return out;
}
