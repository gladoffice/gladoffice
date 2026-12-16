// SPDX-License-Identifier: Apache-2.0
// A map's spec in the published JSON Schema of a `.glad` file, as map/glad.ts keeps it
// (docs/spec/map-element.md, 3 and 7).
import {
  MAX_CAMERA_STOPS,
  MAP_COLOR_KEYS,
  MAP_DELAY_MS,
  MAP_PROJECTIONS,
  MAP_STEP_MS,
  MAP_VALUE_MAX,
  MAP_VEHICLES,
} from '../types-map'
import { EASING_IDS, STEPPED_FPS } from '../animation/easing'
import { color, list, obj, oneOf, pattern, range, str, yes } from '../export/glad-schema-values'

const id = pattern(/^[A-Z0-9]{3}$/)
const lon = range(-180, 180)
const region = {
  anyOf: [
    { const: 'world' },
    obj({ country: id }, ['country'], true),
    obj({ bbox: list(range(-180, 180), { minItems: 4, maxItems: 4 }) }, ['bbox'], true),
  ],
}

export const mapSpec = obj(
  {
    region,
    projection: oneOf(MAP_PROJECTIONS),
    places: list(obj({ name: str, lat: range(-90, 90), lon }, ['name', 'lat', 'lon'])),
    routes: list(
      obj(
        {
          from: str,
          to: str,
          path: { const: 'straight' },
          color,
          width: range(0.5, 40),
          dash: oneOf(['dashed', 'dotted']),
          arrow: yes,
          duration: range(300, MAP_STEP_MS),
          delay: range(0, MAP_DELAY_MS),
          vehicle: oneOf(MAP_VEHICLES),
        },
        ['from', 'to'],
      ),
    ),
    highlights: list(id),
    states: yes,
    colors: obj(Object.fromEntries(MAP_COLOR_KEYS.map((k) => [k, color]))),
    camera: list(
      obj(
        {
          view: {
            anyOf: [
              ...region.anyOf,
              obj({ lat: range(-85, 85), lon, zoom: range(1, 1000) }, ['lat', 'lon', 'zoom'], true),
            ],
          },
          at: range(0, MAP_STEP_MS),
          duration: range(100, MAP_STEP_MS),
          easing: oneOf(EASING_IDS.filter((e) => !Object.hasOwn(STEPPED_FPS, e))),
        },
        ['view'],
      ),
      { maxItems: MAX_CAMERA_STOPS },
    ),
    values: {
      type: 'object',
      propertyNames: id,
      additionalProperties: range(-MAP_VALUE_MAX, MAP_VALUE_MAX),
    },
  },
  ['region'],
)
