// SPDX-License-Identifier: Apache-2.0
/** The Batch convert map's arrows (convert-map-route.js; docs/spec/conversions.md, 10.8). */
export function routeToBoxes(
  map: HTMLElement,
  src: HTMLElement,
  goals: HTMLElement[],
  fallback: number,
): { box: HTMLElement; d: string; length: number }[]
