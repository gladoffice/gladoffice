// SPDX-License-Identifier: Apache-2.0

type Size = { cx: number; cy: number }

/**
 * A table's XML with its columns and rows scaled as its frame goes from one size to another:
 * PowerPoint draws a table by them, not by its frame.
 */
export function scaleTableGrid(xml: string, from: Size, to: Size): string {
  const by = (scale: number) => (_m: string, open: string, size: string) =>
    `${open}${Math.max(1, Math.round(Number(size) * scale))}"`
  let out = xml
  if (from.cx > 0 && from.cx !== to.cx)
    out = out.replace(/(<a:gridCol\s(?:[^>]*\s)?w=")(\d+)"/g, by(to.cx / from.cx))
  if (from.cy > 0 && from.cy !== to.cy)
    out = out.replace(/(<a:tr\s(?:[^>]*\s)?h=")(\d+)"/g, by(to.cy / from.cy))
  return out
}
