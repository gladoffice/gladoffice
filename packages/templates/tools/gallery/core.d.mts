// SPDX-License-Identifier: MIT
// Types of core.mjs (the TheGallery import's pure steps).
export type Segment = [string, ...number[]]
export type Matrix = [number, number, number, number, number, number]
export interface ShapeBox {
  x: number
  y: number
  width: number
  height: number
  path: string
}
export function galleryId(site: string, sites: string[]): string
export function parsePath(d: string): Segment[]
export function transformSegments(segs: Segment[], m: Matrix): Segment[]
export function segmentsBox(segs: Segment[]): { x: number; y: number; width: number; height: number }
export function segmentsToPath(segs: Segment[]): string
export function pathToShape(d: string | Segment[], m: Matrix, opts?: { min?: number }): ShapeBox
export function segmentsToShape(segs: Segment[], opts?: { min?: number }): ShapeBox
export function matrixScale(m: Matrix): number
export function polylines(segs: Segment[]): [number, number][][] | null
export function isConvex(poly: [number, number][]): boolean
export function mapLinks(pages: unknown[], plan: { footer?: string; links?: Record<string, string> }): void
export function clipToConvex(
  segments: [number, number][][],
  poly: number[][],
): [number, number][][]
export function sectionKind(
  key: string,
  opts?: { first?: boolean; header?: boolean; footer?: boolean },
): string
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function restack(draft: any, plan: any): any[]
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function texts(elements: any[]): Generator<any>
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function applyReplacements(
  t: any,
  replacements: { from: string | RegExp; to: string }[],
): string[]
