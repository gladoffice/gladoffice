// SPDX-License-Identifier: Apache-2.0
/** The conversion map's choosing (convert-map-core.js; docs/spec/conversions.md, 10.8). */
export interface ConvertMapOptions {
  /** the `.cmap` element */
  map: HTMLElement
  /** the formats a format converts to */
  targets: (ext: string) => string[]
  /** at this width the map draws no arrows */
  narrow: MediaQueryList
  /** a head at both ends where the target also converts back */
  twoWay?: (from: string, to: string) => boolean
  /** the arrows take the chosen box heading's colour (default true) */
  tint?: boolean
  /** no arrow to a target nearer than this, in CSS pixels from edge to edge (default 0) */
  minLength?: number
  /**
   * one routed arrow per box that holds a target instead of one per chip
   * (`routeToBoxes` from convert-map-route.js); `fallback` is the short arrow's length
   */
  route?: (
    map: HTMLElement,
    src: HTMLElement,
    goals: HTMLElement[],
    fallback: number,
  ) => { box: HTMLElement; d: string; length: number }[]
  /** a click on a format's button; true when the host handled it */
  pick?: (ext: string) => boolean
  onChoose?: (ext: string, quiet: boolean) => void
  onClear?: (quiet: boolean) => void
}

export interface ConvertMap {
  choose(ext: string, quiet?: boolean): void
  clear(quiet?: boolean): void
  draw(): void
  readonly chosen: string | null
  destroy(): void
}

export function mountConvertMap(o: ConvertMapOptions): ConvertMap
