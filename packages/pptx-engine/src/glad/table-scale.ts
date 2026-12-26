// SPDX-License-Identifier: Apache-2.0

type Size = { cx: number; cy: number }

/**
 * A table's XML with its columns and rows scaled as its frame goes from one size to another:
 * PowerPoint draws a table by them, not by its frame.
 */
export function scaleTableGrid(xml: string, from: Size, to: Size): string {
  const scaled = (source: string, sizes: RegExp, was: number, now: number) =>
    was > 0 && was !== now
      ? source.replace(
          sizes,
          (_m, open: string, size: string) =>
            `${open}${Math.max(1, Math.round((Number(size) * now) / was))}"`,
        )
      : source
  const columns = scaled(xml, /(<a:gridCol\s(?:[^>]*\s)?w=")(\d+)"/g, from.cx, to.cx)
  return scaled(columns, /(<a:tr\s(?:[^>]*\s)?h=")(\d+)"/g, from.cy, to.cy)
}
