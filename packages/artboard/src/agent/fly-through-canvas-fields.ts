// SPDX-License-Identifier: Apache-2.0
// Fields for the canvas kind and the foreground canvas (fly-through.md, 10.7 and 14.7).
import { z } from 'zod'

export const board = z.object({
  x: z
    .number()
    .min(-1e6)
    .max(1e6)
    .describe("the board's centre on the plane, units (1 unit = 1 px of a 1080 px high slide)"),
  y: z.number().min(-1e6).max(1e6),
  rotation: z.number().min(-180).max(180).optional().describe('degrees clockwise'),
  scale: z.number().min(0.05).max(20).optional().describe("of the slide's size, default 1"),
  fill: z.string().max(64).optional().describe("the board's card colour"),
  shape: z.string().optional().describe('the board card: rounded, rect, circle or none'),
})
export const lift = z
  .number()
  .min(0)
  .max(1000)
  .describe(
    'canvas: units above the plane (parallax and a shadow with depth), 0 to 1000, default 0',
  )
  .optional()
export const decorationElement = z
  .record(z.string(), z.unknown())
  .describe('canvas: an element as addElement takes it, its box in plane units')
export const canvasFields = {
  plane: z.string().max(64).optional().describe("canvas: the plane's colour"),
  card: z
    .object({
      fill: z.string().max(64).optional(),
      radius: z.number().min(0).max(2000).optional().describe('corner radius in px, 0 to 2000'),
      shadow: z.boolean().optional(),
    })
    .nullable()
    .optional()
    .describe("canvas: the boards' cards; null: none"),
  depth: z
    .object({ tilt: z.number().min(0).max(20).optional().describe('degrees, 0 to 20') })
    .nullable()
    .optional()
    .describe('canvas: slight depth, the plane leaning up to tilt degrees in flight; null: flat'),
  tiltAtRest: z.boolean().optional().describe('canvas: keep the lean at the stops too'),
}
