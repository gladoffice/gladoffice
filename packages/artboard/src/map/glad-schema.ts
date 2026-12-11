// SPDX-License-Identifier: Apache-2.0
// A map's spec in the published JSON Schema of a `.glad` file, as map/glad.ts keeps it
// (docs/spec/map-element.md, 3).
import { MAP_COLOR_KEYS, MAP_PROJECTIONS } from '../types-map'
import { color, list, obj, oneOf, pattern, range, str, yes } from '../export/glad-schema-values'

const id = pattern(/^[A-Z0-9]{3}$/)
const lon = range(-180, 180)

export const mapSpec = obj(
  {
    region: {
      anyOf: [
        { const: 'world' },
        obj({ country: id }, ['country'], true),
        obj({ bbox: list(range(-180, 180), { minItems: 4, maxItems: 4 }) }, ['bbox'], true),
      ],
    },
    projection: oneOf(MAP_PROJECTIONS),
    places: list(obj({ name: str, lat: range(-90, 90), lon }, ['name', 'lat', 'lon'])),
    routes: list(obj({ from: str, to: str, path: { const: 'straight' } }, ['from', 'to'])),
    highlights: list(id),
    states: yes,
    colors: obj(Object.fromEntries(MAP_COLOR_KEYS.map((k) => [k, color]))),
  },
  ['region'],
)
