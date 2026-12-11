// SPDX-License-Identifier: Apache-2.0
// The desktop window's close waits for what the page still has to finish (docs/spec/
// git-folder.md, Saving; docs/spec/desktop.md, Window frame), over a fake
// `__TAURI_INTERNALS__`.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { onWindowCloseRequested } from '../src/desktop'

const calls: { command: string; args: unknown }[] = []
let callbacks: ((event: unknown) => void)[] = []

function fakeDesktop() {
  ;(globalThis as Record<string, unknown>).__TAURI_INTERNALS__ = {
    async invoke(command: string, args: unknown) {
      calls.push({ command, args })
    },
    transformCallback(callback: (event: unknown) => void) {
      callbacks.push(callback)
      return callbacks.length
    },
  }
}

afterEach(() => {
  delete (globalThis as Record<string, unknown>).__TAURI_INTERNALS__
  calls.length = 0
  callbacks = []
  vi.useRealTimers()
})

const commands = () => calls.map((call) => call.command)

describe('desktop window close', () => {
  it('a close from the system waits for the pending version, then closes the window', async () => {
    fakeDesktop()
    let finish = () => {}
    const pending = new Promise<void>((resolve) => (finish = resolve))
    await onWindowCloseRequested(() => pending)
    expect(commands()).toEqual(['plugin:event|listen', 'close_guard_arm'])
    expect(calls[0]!.args).toMatchObject({ event: 'close-requested', handler: 1 })
    callbacks[0]!({ payload: null })
    await Promise.resolve()
    expect(commands()).not.toContain('close_window_now')
    finish()
    await vi.waitFor(() => expect(commands()).toContain('close_window_now'))
  })

  it('closes after 10 s at most when the version is still not made', async () => {
    vi.useFakeTimers()
    fakeDesktop()
    await onWindowCloseRequested(() => new Promise(() => {}))
    callbacks[0]!({ payload: null })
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
    callbacks[0]!({ payload: null })
    await vi.waitFor(() => expect(asked).toBe(1))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(commands()).not.toContain('close_window_now')
    callbacks[0]!({ payload: null })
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
    callbacks[0]!({ payload: null })
    callbacks[0]!({ payload: null })
    expect(asked).toBe(1)
    answer(true)
    await vi.waitFor(() => expect(commands()).toContain('close_window_now'))
  })

  it('a question that cannot be asked closes the window, whose recovery copies keep the changes', async () => {
    fakeDesktop()
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    await onWindowCloseRequested(
      async () => undefined,
      () => Promise.reject(new Error('the chunk did not load')),
    )
    callbacks[0]!({ payload: null })
    await vi.waitFor(() => expect(commands()).toContain('close_window_now'))
    expect(logged).toHaveBeenCalled()
    logged.mockRestore()
  })

  it('closes when the wait fails', async () => {
    fakeDesktop()
    await onWindowCloseRequested(() => Promise.reject(new Error('no git')))
    callbacks[0]!({ payload: null })
    await vi.waitFor(() => expect(commands()).toContain('close_window_now'))
  })
})
