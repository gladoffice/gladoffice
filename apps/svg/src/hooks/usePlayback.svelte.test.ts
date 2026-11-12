// SPDX-License-Identifier: Apache-2.0
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDefaultProject } from '../model/factories'
import { Editor } from '../store/editor.svelte'
import { usePlayback } from './usePlayback.svelte'

describe('usePlayback', () => {
  let editor: Editor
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
    editor = new Editor({ project })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('advances by frame timestamps, wraps loops, and pauses at the end', () => {
    const unmount = $effect.root(() => usePlayback(editor))
    flushSync()

    editor.playback.play()
    flushSync()
    const runFrame = (now: number) => {
      const next = callbacks.entries().next().value as [number, FrameRequestCallback] | undefined
      expect(next).toBeDefined()
      callbacks.delete(next![0])
      next![1](now)
    }

    runFrame(40)
    expect(editor.playback.currentTime).toBe(40)

    editor.playback.seek(90)
    editor.playback.setLoop(true)
    runFrame(60)
    expect(editor.playback.currentTime).toBe(10)
    expect(editor.playback.playing).toBe(true)

    editor.playback.seek(90)
    editor.playback.setLoop(false)
    runFrame(80)
    expect(editor.playback.currentTime).toBe(100)
    expect(editor.playback.playing).toBe(false)

    unmount()
  })
})
