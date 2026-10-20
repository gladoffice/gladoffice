// SPDX-License-Identifier: Apache-2.0
// Reading stylepick's static files (docs/spec/stylepick.md 5.8.11 and 7.1): the engine and
// picker and prompt adapters read them below the data folder (style-service.ts finds it).

/** a data file by its path below the data folder; rejects when it is missing */
export type ReadData = (path: string) => Promise<unknown>

/** `fetch` below `base` (the data folder's URL) */
export function fetchData(base: string): ReadData {
  return async (path) => {
    const response = await fetch(new URL(path, base))
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`)
    return response.json()
  }
}
