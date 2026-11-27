// SPDX-License-Identifier: Apache-2.0

const FORMAT = 'glad-svg-library'
const SCHEMA = 1

/** Accepts a current index or the index in existing packs. */
export function readLibraryIndex(index) {
  if (!Array.isArray(index?.assets)) return null
  const legacy = index.format === undefined && index.schema === undefined && index.version === 1
  return legacy || (index.format === FORMAT && index.schema === SCHEMA) ? index : null
}

/** An index in the current format, including entries read from existing packs. */
export function writeLibraryIndex(assets, license) {
  return {
    format: FORMAT,
    schema: SCHEMA,
    license,
    assets: assets.map((asset) => (asset.view === 'top-down' ? { ...asset, view: 'top' } : asset)),
  }
}
