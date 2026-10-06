import { createStore } from 'zustand/vanilla'

export interface ViewportState {
  zoom: number; panX: number; panY: number;
  setViewport(z: number, x: number, y: number): void;
  zoomToFit(): void;
}

type FitViewport = () => { zoom: number; panX: number; panY: number } | null

let fitViewport: FitViewport | null = null

export function setViewportFitHandler(handler: FitViewport | null): void {
  fitViewport = handler
}

export const useViewportStore = createStore<ViewportState>((set) => ({
  zoom: 1,
  panX: 0,
  panY: 0,
  setViewport(zoom, panX, panY) {
    set({ zoom, panX, panY })
  },
  zoomToFit() {
    const fitted = fitViewport?.()
    set(fitted ?? { zoom: 0.8, panX: 0, panY: 0 })
  },
}))
