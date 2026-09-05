import { beforeEach, describe, expect, it } from 'vitest'
import { createBlankProject } from '../model/factories'
import { createIntroSample } from '../samples/intro'
import { defaultModeForProject, enterMode, toggleMode, useModeStore } from './mode'
import { usePlaybackStore } from './playback'
import { useTimelineStore } from './timeline'

describe('mode store', () => {
  beforeEach(() => {
    useModeStore.setState({ mode: 'animate' })
    usePlaybackStore.setState({ currentTime: 0, playing: false, loop: false })
    useTimelineStore.setState({ autoKey: false })
  })

  it('starts in animate mode so the intro sample keeps its v1 first run', () => {
    expect(useModeStore.getState().mode).toBe('animate')
  })

  it('setMode writes the mode without touching playback or auto-key', () => {
    usePlaybackStore.setState({ currentTime: 500, playing: true })
    useTimelineStore.setState({ autoKey: true })

    useModeStore.getState().setMode('design')

    expect(useModeStore.getState().mode).toBe('design')
    expect(usePlaybackStore.getState().playing).toBe(true)
    expect(usePlaybackStore.getState().currentTime).toBe(500)
    expect(useTimelineStore.getState().autoKey).toBe(true)
  })

  it('enterMode("design") pauses, rewinds to zero and switches auto-key off', () => {
    usePlaybackStore.setState({ currentTime: 720, playing: true })
    useTimelineStore.setState({ autoKey: true })

    enterMode('design')

    expect(useModeStore.getState().mode).toBe('design')
    expect(usePlaybackStore.getState().playing).toBe(false)
    expect(usePlaybackStore.getState().currentTime).toBe(0)
    expect(useTimelineStore.getState().autoKey).toBe(false)
  })

  it('enterMode("animate") only sets the mode and leaves auto-key off', () => {
    useModeStore.setState({ mode: 'design' })
    usePlaybackStore.setState({ currentTime: 300, playing: true })

    enterMode('animate')

    expect(useModeStore.getState().mode).toBe('animate')
    expect(usePlaybackStore.getState().playing).toBe(true)
    expect(usePlaybackStore.getState().currentTime).toBe(300)
    expect(useTimelineStore.getState().autoKey).toBe(false)
  })

  it('toggleMode flips the mode and applies the design side effects', () => {
    usePlaybackStore.setState({ currentTime: 900, playing: true })
    useTimelineStore.setState({ autoKey: true })

    toggleMode()

    expect(useModeStore.getState().mode).toBe('design')
    expect(usePlaybackStore.getState().playing).toBe(false)
    expect(usePlaybackStore.getState().currentTime).toBe(0)
    expect(useTimelineStore.getState().autoKey).toBe(false)

    usePlaybackStore.setState({ currentTime: 450, playing: true })
    toggleMode()

    expect(useModeStore.getState().mode).toBe('animate')
    expect(usePlaybackStore.getState().playing).toBe(true)
    expect(usePlaybackStore.getState().currentTime).toBe(450)
  })

  it('defaultModeForProject picks animate only for projects that carry tracks', () => {
    expect(defaultModeForProject(createBlankProject())).toBe('design')
    expect(defaultModeForProject(createIntroSample())).toBe('animate')
    expect(defaultModeForProject({ ...createIntroSample(), tracks: [] })).toBe('design')
  })
})
