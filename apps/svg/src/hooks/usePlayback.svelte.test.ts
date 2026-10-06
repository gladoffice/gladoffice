import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDefaultProject } from '../model/factories'
import { useDocumentStore } from '../store/document'
import { usePlaybackStore } from '../store/playback'
import { usePlayback } from './usePlayback.svelte'

describe('usePlayback', () => {
  let callbacks: Map<number, FrameRequestCallback>
  let nextFrame: number

  beforeEach(() => {
    callbacks = new Map()
    nextFrame = 1
    vi.spyOn(performance, 'now').mockReturnValue(0)
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      const id = nextFrame
      nextFrame += 1
      callbacks.set(id, callback)
      return id
    })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => callbacks.delete(id))
    const project = { ...createDefaultProject(), duration: 100 }
    useDocumentStore.getState().replaceProject(project, true)
    usePlaybackStore.setState({ currentTime: 0, playing: false, loop: false })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('advances by frame timestamps, wraps loops, and pauses at the end', () => {
    const unmount = $effect.root(() => usePlayback())
    flushSync()

    usePlaybackStore.getState().play()
    flushSync()
    const runFrame = (now: number) => {
      const next = callbacks.entries().next().value as [number, FrameRequestCallback] | undefined
      expect(next).toBeDefined()
      callbacks.delete(next![0])
      next![1](now)
    }

    runFrame(40)
    expect(usePlaybackStore.getState().currentTime).toBe(40)

    usePlaybackStore.getState().seek(90)
    usePlaybackStore.getState().setLoop(true)
    runFrame(60)
    expect(usePlaybackStore.getState().currentTime).toBe(10)
    expect(usePlaybackStore.getState().playing).toBe(true)

    usePlaybackStore.getState().seek(90)
    usePlaybackStore.getState().setLoop(false)
    runFrame(80)
    expect(usePlaybackStore.getState().currentTime).toBe(100)
    expect(usePlaybackStore.getState().playing).toBe(false)

    unmount()
  })
})
