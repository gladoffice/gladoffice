// SPDX-License-Identifier: Apache-2.0
import { AsyncLocalStorage } from 'node:async_hooks'
import {
  formatsForRegion,
  setRegionScope,
  type RegionFormats,
} from '@gladoffice/sheets-core/region-formats'

// one MCP server runs many calls at once, each with its own region
const scope = new AsyncLocalStorage<RegionFormats>()
setRegionScope(() => scope.getStore())

/** Without a region: en-US, with a CSV's dates left text (spreadsheet.md, Region formats). */
export function inRegion<T>(region: string | undefined, work: () => Promise<T>): Promise<T> {
  return scope.run(formatsForRegion(region, true), work)
}
