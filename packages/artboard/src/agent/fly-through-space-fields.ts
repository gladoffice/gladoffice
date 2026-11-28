// SPDX-License-Identifier: Apache-2.0
/**
 * The 3D space kind's op fields (docs/spec/fly-through.md, 6 and 9): poses, views, the globe,
 * the environment and the objects, shared by the fly-through's ops (`fly-through-ops.ts`).
 */
import { z } from 'zod'

export const nullable = <T extends z.ZodType>(t: T) => t.nullable().optional()
export const lightField = z.record(z.string(), z.unknown())
const WORLD_LIMIT = 10_000_000
export const MAX_OBJECTS = 24
export const MAX_GLB_CHARS = 30 * 1024 * 1024
const coordinate = z.number().min(-WORLD_LIMIT).max(WORLD_LIMIT).describe('world units')
const worldPoint = z.tuple([coordinate, coordinate, coordinate])
const distance = z.number().min(0).max(WORLD_LIMIT).describe('world units')
const angle = z.number().min(-3600).max(3600).describe('degrees')
export const spacePose = z.object({
  at: worldPoint.describe('centre [x, y, z], one unit per px of a 1080 px high frame'),
  turn: z
    .tuple([angle, angle, angle])
    .optional()
    .describe('degrees, X then Y then Z, default [0, 0, 0]'),
  scale: z
    .number()
    .min(0.01)
    .max(100)
    .optional()
    .describe('scale relative to the frame, default 1'),
})
export const view = z.object({
  eye: worldPoint.describe("the camera's position [x, y, z] in world units"),
  target: worldPoint.describe('where it looks [x, y, z] in world units'),
  fov: z
    .number()
    .min(10)
    .max(100)
    .optional()
    .describe('vertical field of view, degrees, default 42'),
  roll: angle.optional().describe("degrees about the line of sight, default the board's up"),
})
export const name = z.string().max(256).optional()
export const globe = z.object({
  lat: z.number().min(-90).max(90).describe('latitude in degrees'),
  lon: z.number().describe('longitude in degrees, any value, wrapped to -180 through 180'),
  alt: distance.optional().describe('height above the surface in world units'),
  name,
})
const color = z.string().max(64).optional()
const fog = z
  .object({ near: distance, far: distance, color })
  .refine(({ near, far }) => far > near, { path: ['far'], message: 'must be greater than near' })
export const spaceEnvironment = z.object({
  theme: z.string().optional().describe('a road theme id'),
  field: lightField.optional().describe("a light field replacing the theme's"),
  sky: z.enum(['day', 'dusk', 'night', 'space']).optional(),
  stars: z.number().min(0).max(1).optional().describe('star density, a fraction 0-1, default 0'),
  fog: nullable(fog).describe('near and far in world units, or null to turn fog off'),
  clouds: z
    .array(
      z.object({
        kind: z.enum(['puffs', 'particles']),
        count: z.number().min(1).max(5000).optional().describe('number of clouds, 1 to 5000'),
        spread: worldPoint.optional(),
        at: worldPoint.optional(),
        color,
      }),
    )
    .max(8)
    .optional(),
  light: z
    .object({
      sun: worldPoint.optional(),
      intensity: z.number().min(0).max(10).optional().describe('a multiplier, 0 to 10'),
    })
    .optional()
    .describe('key light direction and intensity'),
})
export const spin = z
  .number()
  .min(-3600)
  .max(3600)
  .optional()
  .describe('degrees per second about its own Y')
export const spaceObject = z
  .object({
    body: z
      .enum([
        'sun',
        'mercury',
        'venus',
        'earth',
        'moon',
        'mars',
        'jupiter',
        'saturn',
        'uranus',
        'neptune',
      ])
      .optional()
      .describe('a built-in body, one of each; the Sun lights the others'),
    src: z.string().optional().describe('a self-contained GLB data URL'),
    name,
    pose: spacePose,
    spin,
    orbit: z.boolean().optional().describe('a body: draw its orbit about the Sun'),
  })
  .refine(({ body, src }) => (body === undefined) !== (src === undefined), {
    message: 'give exactly one of body or src',
  })
