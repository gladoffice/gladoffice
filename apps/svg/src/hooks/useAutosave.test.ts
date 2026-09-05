import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deserializeProject, serializeProject } from '../io/project-file'
import { createDefaultProject } from '../model/factories'
import type { Project } from '../model/types'
import type { Command } from '../store/commands'
import { useDocumentStore } from '../store/document'
import { AUTOSAVE_KEY, LEGACY_AUTOSAVE_KEY, useAutosave } from './useAutosave'

type AutosaveControls = ReturnType<typeof useAutosave>

let controls: AutosaveControls | null = null

function AutosaveProbe() {
  controls = useAutosave()
  return null
}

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
  let root: Root
  let container: HTMLDivElement

  function mount(stored?: Project) {
    if (stored) localStorage.setItem(AUTOSAVE_KEY, serializeProject(stored))
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    act(() => root.render(createElement(AutosaveProbe)))
    expect(controls).not.toBeNull()
    return setItem
  }

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    vi.useFakeTimers()
    localStorage.clear()
    controls = null
    useDocumentStore.getState().replaceProject(createDefaultProject(), true)
    container = document.createElement('div')
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    localStorage.clear()
    vi.useRealTimers()
    vi.restoreAllMocks()
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: false })
  })

  it('keeps a stored snapshot pending without writing before a decision', () => {
    const recovered = { ...useDocumentStore.getState().project, name: 'Recovered work' }
    const setItem = mount(recovered)

    expect(controls!.restoreAvailable).toBe(true)
    act(() => vi.advanceTimersByTime(4000))
    act(() => {
      window.dispatchEvent(new Event('beforeunload'))
      window.dispatchEvent(new Event('pagehide'))
    })

    expect(setItem).not.toHaveBeenCalled()
    expect(storedProject().name).toBe('Recovered work')
  })

  it('uses the restored project as the baseline and saves later edits', () => {
    const recovered = { ...useDocumentStore.getState().project, name: 'Recovered work' }
    const setItem = mount(recovered)

    act(() => controls!.restore())
    expect(controls!.restoreAvailable).toBe(false)
    expect(useDocumentStore.getState().project.name).toBe('Recovered work')
    act(() => vi.advanceTimersByTime(2000))
    expect(setItem).not.toHaveBeenCalled()

    act(() => useDocumentStore.getState().execute(renameCommand('Recovered edit')))
    act(() => vi.advanceTimersByTime(1999))
    expect(setItem).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(1))

    expect(setItem).toHaveBeenCalledTimes(1)
    expect(storedProject().name).toBe('Recovered edit')
  })

  it('allows the default project to be saved after Discard and an edit', () => {
    const recovered = { ...useDocumentStore.getState().project, name: 'Recovered work' }
    const setItem = mount(recovered)

    act(() => controls!.discard())
    expect(controls!.restoreAvailable).toBe(false)
    expect(localStorage.getItem(AUTOSAVE_KEY)).toBeNull()
    act(() => vi.advanceTimersByTime(2000))
    expect(setItem).not.toHaveBeenCalled()

    act(() => useDocumentStore.getState().execute(renameCommand('Default edit')))
    act(() => vi.advanceTimersByTime(2000))

    expect(setItem).toHaveBeenCalledTimes(1)
    expect(storedProject().name).toBe('Default edit')
  })

  it('treats an edit before a decision as an implicit Discard', () => {
    const recovered = { ...useDocumentStore.getState().project, name: 'Recovered work' }
    const setItem = mount(recovered)

    act(() => useDocumentStore.getState().execute(renameCommand('Edited default')))
    expect(controls!.restoreAvailable).toBe(false)
    act(() => vi.advanceTimersByTime(2000))

    expect(setItem).toHaveBeenCalledTimes(1)
    expect(storedProject().name).toBe('Edited default')
  })

  it('never writes during an unchanged session', () => {
    const setItem = mount()

    act(() => vi.advanceTimersByTime(4000))
    act(() => {
      window.dispatchEvent(new Event('beforeunload'))
      window.dispatchEvent(new Event('pagehide'))
    })

    expect(setItem).not.toHaveBeenCalled()
    expect(localStorage.getItem(AUTOSAVE_KEY)).toBeNull()
  })

  it('adopts a pre-rename autosave and clears the legacy key', () => {
    const recovered = { ...useDocumentStore.getState().project, name: 'Legacy work' }
    localStorage.setItem(LEGACY_AUTOSAVE_KEY, serializeProject(recovered))
    mount()

    expect(controls!.restoreAvailable).toBe(true)
    expect(localStorage.getItem(LEGACY_AUTOSAVE_KEY)).toBeNull()
    expect(storedProject().name).toBe('Legacy work')

    act(() => controls!.restore())
    expect(useDocumentStore.getState().project.name).toBe('Legacy work')
  })

  it('keeps an existing autosave when a legacy key is also present', () => {
    const legacy = { ...useDocumentStore.getState().project, name: 'Legacy work' }
    localStorage.setItem(LEGACY_AUTOSAVE_KEY, serializeProject(legacy))
    const current = { ...useDocumentStore.getState().project, name: 'Current work' }
    mount(current)

    expect(controls!.restoreAvailable).toBe(true)
    expect(storedProject().name).toBe('Current work')
  })

  it.each(['beforeunload', 'pagehide'])('flushes a modified pending save on %s', (eventName) => {
    const setItem = mount()

    act(() => useDocumentStore.getState().execute(renameCommand('Flush me')))
    expect(setItem).not.toHaveBeenCalled()
    act(() => window.dispatchEvent(new Event(eventName)))

    expect(setItem).toHaveBeenCalledTimes(1)
    expect(storedProject().name).toBe('Flush me')
    act(() => vi.advanceTimersByTime(2000))
    expect(setItem).toHaveBeenCalledTimes(1)
  })
})
