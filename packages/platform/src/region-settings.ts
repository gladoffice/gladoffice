// SPDX-License-Identifier: Apache-2.0
// Settings › Region's list and choice and the Docs default paper (docs/spec/shell.md, Settings ›
// Region): apart from region.ts, which every editor that formats or pages reads at first open.
import { readLocalPref, removeLocalPref, writeLocalPref } from './local-pref'
import {
  REGION_KEY,
  defaultRegion,
  isRegion,
  paperForRegion,
  region,
  setRegionMark,
} from './region'

/** every region Intl names, as two-letter codes */
export function regionCodes(): string[] {
  const codes: string[] = []
  for (let a = 65; a <= 90; a++)
    for (let b = 65; b <= 90; b++) {
      const code = String.fromCharCode(a, b)
      if (isRegion(code)) codes.push(code)
    }
  return codes
}

/** Keeps a region choice; the default region stores nothing, so it follows the system. */
export function chooseRegion(code: string): void {
  const byDefault = code === defaultRegion()
  if (byDefault) removeLocalPref(REGION_KEY)
  else writeLocalPref(REGION_KEY, code)
  setRegionMark('region', byDefault || readLocalPref(REGION_KEY) === code ? undefined : code)
}

/** Word's Size gallery, in Word's order; portrait twips */
export const PAPER_SIZES: ReadonlyArray<{ key: string; name: string; w: number; h: number }> = [
  { key: 'letter', name: 'Letter', w: 12240, h: 15840 },
  { key: 'legal', name: 'Legal', w: 12240, h: 20160 },
  { key: 'executive', name: 'Executive', w: 10440, h: 15120 },
  { key: 'a3', name: 'A3', w: 16838, h: 23811 },
  { key: 'a4', name: 'A4', w: 11906, h: 16838 },
  { key: 'a5', name: 'A5', w: 8391, h: 11906 },
  { key: 'b4', name: 'B4 (JIS)', w: 14572, h: 20639 },
  { key: 'b5', name: 'B5 (JIS)', w: 10319, h: 14572 },
  { key: 'tabloid', name: 'Tabloid', w: 15840, h: 24480 },
  { key: 'statement', name: 'Statement', w: 7920, h: 12240 },
  { key: 'env10', name: 'Envelope #10', w: 5940, h: 13680 },
  { key: 'envdl', name: 'Envelope DL', w: 6237, h: 12474 },
  { key: 'envc5', name: 'Envelope C5', w: 9185, h: 12983 },
]

/** where the app keeps the Docs default paper, a PAPER_SIZES key; unset follows the region */
export const DEFAULT_PAPER_KEY = 'gladoffice.docs.defaultPaper'

const paperOf = (key: string | null) => PAPER_SIZES.find((paper) => paper.key === key)

/** Docs' paper for a new document and a Word section without a size. */
export function defaultPaper(): (typeof PAPER_SIZES)[number] {
  return (
    paperOf(readLocalPref(DEFAULT_PAPER_KEY)) ?? paperOf(paperForRegion(region()).toLowerCase())!
  )
}

/** Keeps a default paper choice; Region default (`''`) stores nothing. */
export function chooseDefaultPaper(key: string): void {
  if (paperOf(key)) writeLocalPref(DEFAULT_PAPER_KEY, key)
  else removeLocalPref(DEFAULT_PAPER_KEY)
}
