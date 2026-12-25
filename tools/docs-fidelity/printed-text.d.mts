// SPDX-License-Identifier: Apache-2.0
export interface PrintedWords {
  /** the block in the document: tag, index, count of its like */
  block: string
  text: string
  words: number
  /** the sheets that show the words */
  on: number[]
  /** the largest part of the first word's height that a sheet shows */
  share: number
}
export function readPrintedText(): {
  pages: number
  words: number
  missing: (PrintedWords & { after: number })[]
  cut: PrintedWords[]
  doubled: PrintedWords[]
  notes: number
  notesPrinted: number
  /** by sheet, the words of its footnotes that are to see */
  noteText: string[]
}
