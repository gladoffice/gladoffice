// SPDX-License-Identifier: Apache-2.0

/** The cells a new picture takes: ~80 px per column and ~22 px per row, at most 480 px wide. */
export function pictureFrame(width: number, height: number): { columns: number; rows: number } {
  const scale = Math.min(1, 480 / Math.max(1, width))
  return {
    columns: Math.min(16, Math.max(2, Math.round((width * scale) / 80))),
    rows: Math.min(40, Math.max(2, Math.round((height * scale) / 22))),
  }
}
