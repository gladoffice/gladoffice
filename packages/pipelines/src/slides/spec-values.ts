// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** Value readers the page spec's element parsers share (moved out of page-spec.ts). */

/** An element's frame on the spec canvas, px. */
export interface SpecBase {
  x: number
  y: number
  w: number
  h: number
  /** the element's name in the Selection Pane, by which an op finds it after the build */
  name?: string
}

export function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
}

/** #RGB / #RRGGBB / #RRGGBBAA → normalized #RRGGBB(AA), else undefined */
export function normColor(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined
  let hex = v.trim().replace(/^#/, '').toUpperCase()
  if (/^[0-9A-F]{3}$/.test(hex)) hex = [...hex].map((c) => c + c).join('')
  return /^[0-9A-F]{6}([0-9A-F]{2})?$/.test(hex) ? `#${hex}` : undefined
}

export function num(v: unknown): number | undefined {
  const n = typeof v === 'string' ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined
}
