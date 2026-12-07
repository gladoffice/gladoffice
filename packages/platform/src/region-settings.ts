// SPDX-License-Identifier: Apache-2.0
// Settings › Region's list and choice (docs/spec/shell.md, Settings › Region): in the Settings
// dialog's chunk, apart from region.ts, which the editors that format or page read at first open.
import { readLocalPref, removeLocalPref, writeLocalPref } from './local-pref'
import { REGION_KEY, defaultRegion, isRegion, setRegionMark } from './region'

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
