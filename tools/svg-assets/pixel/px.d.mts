// SPDX-License-Identifier: Apache-2.0
// Types for the parts of px.mjs that packages import (packages/templates' pixel import).

export interface PixelProblem {
  rule: string
  message: string
  line?: number
}

/** A compiled `.px` asset (`compilePx(...).asset`). */
export interface PixelAsset {
  id: string
  name: string
  tags: string[]
  category: string
  view: string
  grid: [number, number]
  palette: string
  fps: number | null
  clips: Record<string, string[]>
  author: string
  frames: { name: string | null; pixels: (string | null)[][] }[]
}

/** The palettes by id (`palettes/*.json`). */
export type PixelPalettes = Record<string, unknown>

export function loadPalettes(dir?: string): PixelPalettes
export function collectPx(paths: string[]): string[]
