import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deserializeProject, serializeProject } from '../io/project-file'
import { createDefaultProject } from '../model/factories'
import type { Project } from '../model/types'
import type { Command } from '../store/commands'
import { useDocumentStore } from '../store/document'
import { AUTOSAVE_KEY, useAutosave } from './useAutosave.svelte'

type AutosaveControls = ReturnType<typeof useAutosave>

let controls: AutosaveControls | null = null

function renameCommand(name: string): Command {
  return {
    label: `Rename to ${name}`,
    apply(project) {
      return { ...project, name }
    },
    invert(project) {
      return project
    },
  }
}

function storedProject(): Project {
  const raw = localStorage.getItem(AUTOSAVE_KEY)
  expect(raw).not.toBeNull()
  return deserializeProject(raw!).project
}

describe('useAutosave', () => {
  let unmount: () => void

  function mount(stored?: Project) {
    if (stored) localStorage.setItem(AUTOSAVE_KEY, serializeProject(stored))
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    unmount = $effect.root(() => {
      controls = useAutosave()
    })
    flushSync()
    expect(controls).not.toBeNull()
    return setItem
  }

  beforeEach(() => {
    vi.useFakeTimers()
    localStorage.clear()
    controls = null
    useDocumentStore.getState().replaceProject(createDefaultProject(), true)
  })

  afterEach(() => {
    unmount()
    localStorage.clear()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('keeps a stored snapshot pending without writing before a decision', () => {
    const recovered = { ...useDocumentStore.getState().project, name: 'Recovered work' }
    const setItem = mount(recovered)

    expect(controls!.restoreAvailable).toBe(true)
    vi.advanceTimersByTime(4000)
    window.dispatchEvent(new Event('beforeunload'))
    window.dispatchEvent(new Event('pagehide'))

    expect(setItem).not.toHaveBeenCalled()
    expect(storedProject().name).toBe('Recovered work')
  })

  it('uses the restored project as the baseline and saves later edits', () => {
    const recovered = { ...useDocumentStore.getState().project, name: 'Recovered work' }
    const setItem = mount(recovered)

    controls!.restore()
    expect(controls!.restoreAvailable).toBe(false)
    expect(useDocumentStore.getState().project.name).toBe('Recovered work')
    vi.advanceTimersByTime(2000)
    expect(setItem).not.toHaveBeenCalled()

    useDocumentStore.getState().execute(renameCommand('Recovered edit'))
    vi.advanceTimersByTime(1999)
    expect(setItem).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)

    expect(setItem).toHaveBeenCalledTimes(1)
    expect(storedProject().name).toBe('Recovered edit')
  })

  it('allows the default project to be saved after Discard and an edit', () => {
    const recovered = { ...useDocumentStore.getState().project, name: 'Recovered work' }
    const setItem = mount(recovered)

    controls!.discard()
    expect(controls!.restoreAvailable).toBe(false)
    expect(localStorage.getItem(AUTOSAVE_KEY)).toBeNull()
    vi.advanceTimersByTime(2000)
    expect(setItem).not.toHaveBeenCalled()

    useDocumentStore.getState().execute(renameCommand('Default edit'))
    vi.advanceTimersByTime(2000)

    expect(setItem).toHaveBeenCalledTimes(1)
    expect(storedProject().name).toBe('Default edit')
  })

  it('treats an edit before a decision as an implicit Discard', () => {
    const recovered = { ...useDocumentStore.getState().project, name: 'Recovered work' }
    const setItem = mount(recovered)

    useDocumentStore.getState().execute(renameCommand('Edited default'))
    expect(controls!.restoreAvailable).toBe(false)
    vi.advanceTimersByTime(2000)

    expect(setItem).toHaveBeenCalledTimes(1)
    expect(storedProject().name).toBe('Edited default')
  })

  it('never writes during an unchanged session', () => {
    const setItem = mount()

    vi.advanceTimersByTime(4000)
    window.dispatchEvent(new Event('beforeunload'))
    window.dispatchEvent(new Event('pagehide'))

    expect(setItem).not.toHaveBeenCalled()
    expect(localStorage.getItem(AUTOSAVE_KEY)).toBeNull()
  })

  it.each(['beforeunload', 'pagehide'])('flushes a modified pending save on %s', (eventName) => {
    const setItem = mount()

    useDocumentStore.getState().execute(renameCommand('Flush me'))
    expect(setItem).not.toHaveBeenCalled()
    window.dispatchEvent(new Event(eventName))

    expect(setItem).toHaveBeenCalledTimes(1)
    expect(storedProject().name).toBe('Flush me')
    vi.advanceTimersByTime(2000)
    expect(setItem).toHaveBeenCalledTimes(1)
  })
})
