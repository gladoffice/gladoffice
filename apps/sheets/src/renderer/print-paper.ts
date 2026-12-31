// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/// The paper a sheet prints on, for the print layout and the page cutter.

import type { WorkbookExportPdfRequest } from '../shared/desktop-api'

type Paper = WorkbookExportPdfRequest['pageSize']

/// OOXML paper-size code → Electron pageSize (custom sizes in inches; ECMA-376 §18.3.1.70).
const PAPER_SIZES: Record<number, Paper> = {
  1: 'Letter',
  2: 'Letter',
  3: 'Tabloid',
  4: { width: 17, height: 11 },
  5: 'Legal',
  6: { width: 5.5, height: 8.5 },
  7: { width: 7.25, height: 10.5 },
  8: 'A3',
  9: 'A4',
  10: 'A4',
  11: 'A5',
  12: { width: 9.84, height: 13.9 },
  13: { width: 7.17, height: 10.12 },
  14: { width: 8.5, height: 13 },
  15: { width: 8.46, height: 10.83 },
  16: { width: 10, height: 14 },
  18: 'Letter',
}

const PAPER_WIDTH_INCHES: Record<string, number> = {
  Letter: 8.5,
  Tabloid: 11,
  Legal: 8.5,
  A3: 11.69,
  A4: 8.27,
  A5: 5.83,
}

/// The paper of an OOXML paper-size code; A4 for one not listed.
export const printPaper = (code: number): Paper => PAPER_SIZES[code] ?? 'A4'

/// The sheet of paper as it prints, in inches (landscape turns it).
export function paperInches(
  pageSize: Paper,
  landscape: boolean,
): { width: number; height: number } {
  const [width, height] =
    typeof pageSize === 'string'
      ? [PAPER_WIDTH_INCHES[pageSize] ?? 8.27, paperHeightInches(pageSize)]
      : [pageSize.width, pageSize.height]
  return landscape ? { width: height, height: width } : { width, height }
}

function paperHeightInches(name: string): number {
  const heights: Record<string, number> = {
    Letter: 11,
    Tabloid: 17,
    Legal: 14,
    A3: 16.54,
    A4: 11.69,
    A5: 8.27,
  }
  return heights[name] ?? 11.69
}
