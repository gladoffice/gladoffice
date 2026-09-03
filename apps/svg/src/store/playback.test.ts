import { beforeEach, describe, expect, it } from 'vitest'
import { usePlaybackStore } from './playback'

describe('playback store', () => {
  beforeEach(() => {
    usePlaybackStore.setState({ currentTime: 0, playing: false, loop: false })
  })

  it('plays, pauses, seeks safely, and sets looping', () => {
    usePlaybackStore.getState().play()
    expect(usePlaybackStore.getState().playing).toBe(true)
    usePlaybackStore.getState().seek(125.5)
    expect(usePlaybackStore.getState().currentTime).toBe(125.5)
    usePlaybackStore.getState().seek(-10)
    expect(usePlaybackStore.getState().currentTime).toBe(0)
    usePlaybackStore.getState().setLoop(true)
    expect(usePlaybackStore.getState().loop).toBe(true)
    usePlaybackStore.getState().pause()
    expect(usePlaybackStore.getState().playing).toBe(false)
  })
})
