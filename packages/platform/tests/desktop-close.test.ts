// SPDX-License-Identifier: Apache-2.0
// The desktop window's close waits for what the page still has to finish (docs/spec/
// git-folder.md, Saving; docs/spec/desktop.md, Window frame), over a fake Electron preload.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { onWindowCloseRequested } from '../src/desktop'
import { fakeElectron, removeFakeElectron, type FakeElectron } from './fake-electron'

const calls: { command: string; args: unknown }[] = []
let app: FakeElectron

function fakeDesktop() {
  app = fakeElectron((command, args) => void calls.push({ command, args }))
}

const closeRequested = () => app.emit('close-requested', null)

afterEach(() => {
  removeFakeElectron()
  calls.length = 0
  vi.useRealTimers()
})

const commands = () => calls.map((call) => call.command)

describe('desktop window close', () => {
  it('a close from the system waits for the pending version, then closes the window', async () => {
    fakeDesktop()
    let finish = () => {}
    const pending = new Promise<void>((resolve) => (finish = resolve))
    await onWindowCloseRequested(() => pending)
    expect(commands()).toEqual(['close_guard_arm'])
    expect(app.listening('close-requested')).toBe(1)
    closeRequested()
    await Promise.resolve()
    // the page answers at once, so the app's own fallback stops
    expect(commands()).toEqual(['close_guard_arm', 'close_guard_answered'])
    expect(commands()).not.toContain('close_window_now')
    finish()
    await vi.waitFor(() => expect(commands()).toContain('close_window_now'))
  })

  it('closes after 10 s at most when the version is still not made', async () => {
    vi.useFakeTimers()
    fakeDesktop()
    await onWindowCloseRequested(() => new Promise(() => {}))
    closeRequested()
    await vi.advanceTimersByTimeAsync(9_999)
    expect(commands()).not.toContain('close_window_now')
    await vi.advanceTimersByTimeAsync(1)
    expect(commands()).toContain('close_window_now')
  })

  it('asks about unsaved changes first: Cancel keeps the window, a later close asks again', async () => {
    fakeDesktop()
    const answers = [false, true]
    let asked = 0
    await onWindowCloseRequested(
      async () => undefined,
      async () => answers[asked++]!,
    )
    closeRequested()
    await vi.waitFor(() => expect(asked).toBe(1))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(commands()).not.toContain('close_window_now')
    closeRequested()
    await vi.waitFor(() => expect(commands()).toContain('close_window_now'))
    expect(asked).toBe(2)
  })

  it('a close asked for while the question is open asks nothing more', async () => {
    fakeDesktop()
    let answer = (_close: boolean) => {}
    let asked = 0
    await onWindowCloseRequested(
      async () => undefined,
      () => {
        asked++
        return new Promise<boolean>((resolve) => (answer = resolve))
      },
    )
    closeRequested()
    closeRequested()
    expect(asked).toBe(1)
    answer(true)
    await vi.waitFor(() => expect(commands()).toContain('close_window_now'))
  })

  it('a close asked for while the window waits for a pending version asks nothing more', async () => {
    vi.useFakeTimers()
    fakeDesktop()
    let asked = 0
    await onWindowCloseRequested(
      () => new Promise(() => {}),
      async () => (asked++, true),
    )
    closeRequested()
    await vi.advanceTimersByTimeAsync(5_000)
    closeRequested()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(asked).toBe(1)
    expect(commands().filter((command) => command === 'close_window_now')).toHaveLength(1)
  })

  it('a question that cannot be asked closes the window, whose recovery copies keep the changes', async () => {
    fakeDesktop()
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    await onWindowCloseRequested(
      async () => undefined,
      () => Promise.reject(new Error('the chunk did not load')),
    )
    closeRequested()
    await vi.waitFor(() => expect(commands()).toContain('close_window_now'))
    expect(logged).toHaveBeenCalled()
    logged.mockRestore()
  })

  it('closes when the wait fails', async () => {
    fakeDesktop()
    await onWindowCloseRequested(() => Promise.reject(new Error('no git')))
    closeRequested()
    await vi.waitFor(() => expect(commands()).toContain('close_window_now'))
  })
})
