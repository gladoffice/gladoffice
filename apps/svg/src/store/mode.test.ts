// SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it } from 'vitest'
import { createBlankProject, createDefaultProject } from '../model/factories'
import { defaultModeForProject, enterMode, toggleMode, viewModeOf } from './mode'
import { Editor } from './editor.svelte'

let editor = new Editor()
beforeEach(() => {
  editor = new Editor()
})

describe('mode store', () => {
  beforeEach(() => {
    Object.assign(editor.mode, { mode: 'animate' })
    Object.assign(editor.playback, { currentTime: 0, playing: false, loop: false })
    Object.assign(editor.timeline, { autoKey: false })
  })

  it('starts in animate mode until a loaded document picks its mode', () => {
    expect(editor.mode.mode).toBe('animate')
  })

  it('setMode writes the mode without touching playback or auto-key', () => {
    Object.assign(editor.playback, { currentTime: 500, playing: true })
    Object.assign(editor.timeline, { autoKey: true })

    editor.mode.setMode('design')

    expect(editor.mode.mode).toBe('design')
    expect(editor.playback.playing).toBe(true)
    expect(editor.playback.currentTime).toBe(500)
    expect(editor.timeline.autoKey).toBe(true)
  })

  it('enterMode("design") pauses, rewinds to zero and switches auto-key off', () => {
    Object.assign(editor.playback, { currentTime: 720, playing: true })
    Object.assign(editor.timeline, { autoKey: true })

    enterMode(editor, 'design')

    expect(editor.mode.mode).toBe('design')
    expect(editor.playback.playing).toBe(false)
    expect(editor.playback.currentTime).toBe(0)
    expect(editor.timeline.autoKey).toBe(false)
  })

  it('entering Animate turns auto-key on and Design turns it off', () => {
    Object.assign(editor.mode, { mode: 'design' })
    Object.assign(editor.playback, { currentTime: 300, playing: true })

    enterMode(editor, 'animate')

    expect(editor.mode.mode).toBe('animate')
    expect(editor.playback.playing).toBe(true)
    expect(editor.playback.currentTime).toBe(300)
    expect(editor.timeline.autoKey).toBe(true)

    enterMode(editor, 'design')
    expect(editor.timeline.autoKey).toBe(false)
  })

  it('a new tab records by default, and Animate again keeps a choice made in Animate', () => {
    expect(new Editor().timeline.autoKey).toBe(true)
    Object.assign(editor.mode, { mode: 'animate' })
    editor.timeline.setAutoKey(false)

    enterMode(editor, 'animate')

    expect(editor.timeline.autoKey).toBe(false)
  })

  it('toggleMode flips the mode and applies the design side effects', () => {
    Object.assign(editor.playback, { currentTime: 900, playing: true })
    Object.assign(editor.timeline, { autoKey: true })

    toggleMode(editor)

    expect(editor.mode.mode).toBe('design')
    expect(editor.playback.playing).toBe(false)
    expect(editor.playback.currentTime).toBe(0)
    expect(editor.timeline.autoKey).toBe(false)

    Object.assign(editor.playback, { currentTime: 450, playing: true })
    toggleMode(editor)

    expect(editor.mode.mode).toBe('animate')
    expect(editor.playback.playing).toBe(true)
    expect(editor.playback.currentTime).toBe(450)
    expect(editor.timeline.autoKey).toBe(true)
  })

  it('Code mode is Design with the pane, and Design or Animate leaves it', () => {
    Object.assign(editor.playback, { currentTime: 600, playing: true })
    Object.assign(editor.timeline, { autoKey: true })

    enterMode(editor, 'code')

    expect([editor.mode.mode, editor.mode.code]).toEqual(['design', true])
    expect(viewModeOf(editor)).toBe('code')
    expect([editor.playback.playing, editor.playback.currentTime]).toEqual([false, 0])
    expect(editor.timeline.autoKey).toBe(false)
    enterMode(editor, 'design')
    expect(viewModeOf(editor)).toBe('design')
    enterMode(editor, 'code')
    // Shift+A from Code goes to Animate
    toggleMode(editor)
    expect([editor.mode.mode, editor.mode.code]).toEqual(['animate', false])
  })

  it('defaultModeForProject picks animate only for projects that carry tracks', () => {
    expect(defaultModeForProject(createBlankProject())).toBe('design')
    const project = createDefaultProject()
    const nodeId = project.rootIds[0]
    const animated = {
      ...project,
      tracks: [
        {
          id: 'track',
          nodeId,
          property: 'x' as const,
          keyframes: [{ id: 'k', time: 0, value: 0, easing: { kind: 'linear' as const } }],
        },
      ],
    }
    expect(defaultModeForProject(animated)).toBe('animate')
    expect(defaultModeForProject(project)).toBe('design')
  })
})
