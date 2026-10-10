// SPDX-License-Identifier: Apache-2.0
import type { ImageSource } from '@/engine/pdfium/objects';

export type StaticFormMark = 'check' | 'cross';

/** Transparent document artwork; no font, canvas, network or theme dependency. */
export function staticFormMark(kind: StaticFormMark): ImageSource {
  const size = 96;
  const lines =
    kind === 'check'
      ? [
          [18, 48, 39, 70],
          [39, 70, 79, 24],
        ]
      : [
          [24, 24, 72, 72],
          [72, 24, 24, 72],
        ];
  const rgba = new Uint8Array(size * size * 4);
  function distance(x: number, y: number, line: number[]) {
    const [x1, y1, x2, y2] = line as [number, number, number, number];
    const dx = x2 - x1,
      dy = y2 - y1;
    const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(x - x1 - t * dx, y - y1 - t * dy);
  }
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let samples = 0;
      for (let sy = 0; sy < 4; sy++)
        for (let sx = 0; sx < 4; sx++) {
          if (lines.some((line) => distance(x + (sx + 0.5) / 4, y + (sy + 0.5) / 4, line) <= 5))
            samples++;
        }
      rgba[(y * size + x) * 4 + 3] = Math.round((samples * 255) / 16);
    }
  return { width: size, height: size, rgba };
}
