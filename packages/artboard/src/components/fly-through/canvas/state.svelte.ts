// SPDX-License-Identifier: Apache-2.0
// The canvas map's view state in Fly-through mode (docs/spec/fly-through.md, 10.8): what is
// selected and how the map is zoomed and panned. Not undoable, never saved.
import type { MapPick, MapView } from './map'

class CanvasMapState {
  pick = $state<MapPick | null>(null)
  boards = $state<string[]>([])
  view = $state<MapView>({ zoom: 1, x: 0, y: 0 })

  reset() {
    this.pick = null
    this.boards = []
    this.view = { zoom: 1, x: 0, y: 0 }
  }
}

export const canvasMap = new CanvasMapState()
