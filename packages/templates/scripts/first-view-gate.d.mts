// SPDX-License-Identifier: MIT
// Types for first-view-gate.mjs.
export const FIRST_VIEW_MS: number
export const MIN_ENTRANCE_MS: number
export function firstViewItems(
  doc: any,
  page: any,
): { steps: any[]; end: number; shortest: number }[]
export function firstViewEntrances(
  doc: any,
): { page: number; name: string; count: number; end: number; shortest: number }[]
export function firstViewGate(templates: any[]): { errors: string[]; checked: number }
