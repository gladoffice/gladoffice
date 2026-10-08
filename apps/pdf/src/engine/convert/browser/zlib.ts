// SPDX-License-Identifier: Apache-2.0
/** Browser stand-in for the one node:zlib call in pdf2docx's PNG encoder (zlib-wrapped deflate). */
import { zlibSync } from 'fflate';

type Level = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export function deflateSync(data: Uint8Array, options: { level?: number } = {}): Uint8Array {
  const level = Math.max(0, Math.min(9, Math.round(options.level ?? 6))) as Level;
  return zlibSync(data, { level });
}
