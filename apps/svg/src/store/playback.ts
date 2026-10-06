import { createStore } from 'zustand/vanilla'

export interface PlaybackState {
  currentTime: number
  playing: boolean
  loop: boolean
  play(): void
  pause(): void
  seek(t: number): void
  setLoop(b: boolean): void
}

export const usePlaybackStore = createStore<PlaybackState>((set) => ({
  currentTime: 0,
  playing: false,
  loop: false,
  play: () => set({ playing: true }),
  pause: () => set({ playing: false }),
  seek: (time) => set({ currentTime: Number.isFinite(time) ? Math.max(0, time) : 0 }),
  setLoop: (loop) => set({ loop }),
}))
