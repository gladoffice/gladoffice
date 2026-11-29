// SPDX-License-Identifier: Apache-2.0
import type { FlyThroughKindModule, PlaneShot } from '../kind'

// The export writes separate bundles. The canvas runtime registers its kind before the world starts.
const KEY = '__gladofficeFlyThroughCanvas'
interface CanvasRuntime {
  stack(world: FlyThroughKindModule): FlyThroughKindModule
  sitePlanes(
    sections: HTMLElement[],
    win: Window,
  ): {
    measure(): number[]
    draw(shots: PlaneShot[]): void
    clear(): void
  }
}
type CanvasRuntimeHost = { [KEY]?: CanvasRuntime }

export const canvasRuntime = () => (globalThis as CanvasRuntimeHost)[KEY]

export const setCanvasRuntime = (runtime: CanvasRuntime): void =>
  void ((globalThis as CanvasRuntimeHost)[KEY] = runtime)
