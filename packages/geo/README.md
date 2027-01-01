<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/geo

The maps' data and maths (docs/spec/map-element.md): Natural Earth countries, states and
places decoded from the geo pack, the two projections (Equal Earth, Mercator), offline place
and country lookup, great-circle routes, and the capitals and large cities with their names in
the interface languages. Environment-free core; it needs only `@gladoffice/i18n`. It does
not build map elements: that is `@gladoffice/artboard`'s `map/build.ts`.

## Public API

- `.`: `project`, `wrapLon`, `worldEdge`, `greatCircle`, `splitAtSeam`, `PROJECTIONS`;
  `decodeCountries`, `decodeRegions`, `decodePlaces`, `findCountry`, `findPlace`,
  `normalizeName` and the file and data types.
- `./cities`: `CITIES`, `findCity`, `searchCities`, `cityLabel`; `./city-names`: `loadCityNames(lang)`.
  The globe's city stops and Tools' time zones use them.
- `./files`: `geoFileUrl(file)`, the one place a build names the served `geo/` folder, and
  `GEO_FILES`.

## Layout

- `files/` (git-ignored, the `geo` pack, `bun run assets:fetch`): `countries.json`,
  `admin1.json`, `places.json`.
- `tools/build-data.mjs --from <folder>`: writes `files/` from Natural Earth's GeoJSON
  (ASSET-MODIFICATIONS.md, Map data); then `node tools/packs/packs.mjs pack`.
- `src/`, `tests/`.

## Test

- `bun run --filter @gladoffice/geo test` and `bun run --filter @gladoffice/geo typecheck`
- The map element's tests: `packages/artboard/src/map/build.test.ts`,
  `packages/artboard/src/agent/map-ops.test.ts`, `packages/cli/tests/design-map.test.ts`,
  `e2e/web/video-map.spec.ts`.

## Rules

- Never OpenStreetMap or tiles (ODbL is share-alike; no third-party requests).
- `files/` is written only by the tool; never edit it by hand.
