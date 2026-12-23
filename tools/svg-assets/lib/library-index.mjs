// SPDX-License-Identifier: Apache-2.0

const FORMAT = 'glad-svg-library'
const SCHEMA = 1

/** `index` when it is a library index this version reads, else null. */
export function readLibraryIndex(index) {
  if (!Array.isArray(index?.assets)) return null
  return index.format === FORMAT && index.schema === SCHEMA ? index : null
}

export function writeLibraryIndex(assets, license) {
  return { format: FORMAT, schema: SCHEMA, license, assets }
}
