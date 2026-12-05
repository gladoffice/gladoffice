// SPDX-License-Identifier: Apache-2.0
// OpenH264 from Cisco in the desktop app (docs/spec/desktop.md, OpenH264 from Cisco).
import { afterEach, describe, expect, it } from 'vitest'
import { OPENH264_CREDIT, desktopOpenH264, openH264On } from '../src/desktop-openh264'

const g = globalThis as Record<string, unknown>
afterEach(() => {
  delete g.__TAURI_INTERNALS__
})

describe('desktopOpenH264', () => {
  it('offers OpenH264 only in the desktop app', () => {
    expect(desktopOpenH264()).toBeNull()
    g.__TAURI_INTERNALS__ = { invoke: async () => undefined }
    expect(desktopOpenH264()).not.toBeNull()
  })

  it('sends a frame as the raw body and reads the key flag and the access unit', async () => {
    const calls: unknown[] = []
    g.__TAURI_INTERNALS__ = {
      async invoke(command: string, args: unknown, options?: { headers?: Record<string, string> }) {
        calls.push([command, args, options?.headers])
        if (command === 'openh264_start') return 7
        if (command === 'openh264_encode') return new Uint8Array([1, 0, 0, 0, 1, 0x65]).buffer
        return { available: true, on: true, ready: true, version: '2.7.0', error: null }
      },
    }
    const host = desktopOpenH264()!
    expect((await host.status()).ready).toBe(true)
    const session = await host.start({ width: 4, height: 2, fps: 30, bitrate: 2_000_000 })
    expect(session).toBe(7)
    const frame = new Uint8Array(12).fill(9)
    const out = await host.encode(session, frame, true, 1033.4)
    expect(out.key).toBe(true)
    expect([...out.data]).toEqual([0, 0, 0, 1, 0x65])
    await host.finish(session)
    expect(calls).toEqual([
      ['openh264_status', {}, undefined],
      ['openh264_start', { width: 4, height: 2, fps: 30, bitrate: 2_000_000 }, undefined],
      ['openh264_encode', frame, { session: '7', key: '1', timestamp: '1033' }],
      ['openh264_finish', { session: 7 }, undefined],
    ])
  })

  it("opens the Licences page's OpenH264 section through the app (the webview opens no window)", async () => {
    const calls: unknown[] = []
    g.__TAURI_INTERNALS__ = {
      async invoke(command: string, args: unknown) {
        calls.push([command, args])
      },
    }
    await desktopOpenH264()!.licence('zh/licenses')
    expect(calls).toEqual([['openh264_licence', { page: 'zh/licenses' }]])
  })

  it("an export's refresh is its own command, which never gives consent", async () => {
    const calls: unknown[] = []
    g.__TAURI_INTERNALS__ = {
      async invoke(command: string) {
        calls.push(command)
        return { available: true, on: true, ready: true, version: '2.7.0', error: null }
      },
    }
    await desktopOpenH264()!.refresh()
    expect(calls).toEqual(['openh264_refresh'])
  })

  it('tells whether the switch is on (and not failed) without downloading anything', async () => {
    expect(await openH264On()).toBe(false)
    const answer = {
      available: true,
      on: true,
      ready: false,
      version: '2.7.0',
      error: null as string | null,
    }
    const calls: string[] = []
    g.__TAURI_INTERNALS__ = {
      async invoke(command: string) {
        calls.push(command)
        return answer
      },
    }
    expect(await openH264On()).toBe(true)
    answer.error = 'offline'
    expect(await openH264On()).toBe(false)
    expect(calls).toEqual(['openh264_status', 'openh264_status'])
  })

  it("the credit is Cisco's exact text", () => {
    expect(OPENH264_CREDIT).toBe('OpenH264 Video Codec provided by Cisco Systems, Inc.')
  })
})
