// SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it } from 'vitest'
import { Editor } from './editor.svelte'

let editor = new Editor()
beforeEach(() => {
  editor = new Editor()
})

describe('playback store', () => {
  beforeEach(() => {
    Object.assign(editor.playback, { currentTime: 0, playing: false, loop: false })
  })

  it('plays, pauses, seeks safely, and sets looping', () => {
    editor.playback.play()
    expect(editor.playback.playing).toBe(true)
    editor.playback.seek(125.5)
    expect(editor.playback.currentTime).toBe(125.5)
    editor.playback.seek(-10)
    expect(editor.playback.currentTime).toBe(0)
    editor.playback.setLoop(true)
    expect(editor.playback.loop).toBe(true)
    editor.playback.pause()
    expect(editor.playback.playing).toBe(false)
  })
})
