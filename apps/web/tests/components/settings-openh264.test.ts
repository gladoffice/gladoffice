// SPDX-License-Identifier: Apache-2.0
// Settings › Video export: OpenH264 from Cisco (docs/spec/desktop.md, OpenH264 from Cisco).
import { afterEach, expect, it, vi } from 'vitest'
import { fireEvent } from '@testing-library/dom'
import { flushSync, mount, tick, unmount } from 'svelte'
import type { DesktopOpenH264, OpenH264Status } from '@gladoffice/platform/desktop-openh264'

const fake = vi.hoisted(() => ({ host: null as DesktopOpenH264 | null }))
vi.mock('@gladoffice/platform/desktop-openh264', async (original) => ({
  ...(await original<typeof import('@gladoffice/platform/desktop-openh264')>()),
  desktopOpenH264: () => fake.host,
}))

const { default: SettingsOpenH264 } = await import('../../src/components/SettingsOpenH264.svelte')
const { dialogs } = await import('../../src/lib/dialogs.svelte')

const status = (s: Partial<OpenH264Status>): OpenH264Status => ({
  available: true,
  on: false,
  ready: false,
  version: '2.7.0',
  error: null,
  ...s,
})

function host(first: OpenH264Status, enabled: OpenH264Status[] = []) {
  const calls: string[] = []
  fake.host = {
    status: async () => (calls.push('status'), first),
    enable: async () => (
      calls.push('enable'),
      enabled.shift() ?? status({ on: true, ready: true })
    ),
    disable: async () => (calls.push('disable'), status({})),
    refresh: async () => (
      calls.push('refresh'),
      enabled.shift() ?? status({ on: true, ready: true })
    ),
    start: async () => 1,
    encode: async () => ({ key: false, data: new Uint8Array() }),
    finish: async () => undefined,
    licence: async () => undefined,
  }
  return calls
}

let component: ReturnType<typeof mount> | undefined
afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  fake.host = null
  dialogs.confirm = undefined
  document.body.replaceChildren()
})

async function settle() {
  for (let i = 0; i < 5; i++) {
    await tick()
    await Promise.resolve()
  }
  flushSync()
}
async function show() {
  component = mount(SettingsOpenH264, { target: document.body })
  await settle()
}
const box = () => document.getElementById('settings-openh264') as HTMLInputElement | null
const statusLine = () => document.querySelector('[data-openh264-status]')?.textContent?.trim()

it('Settings shows the OpenH264 switch only in the Linux desktop app', async () => {
  await show()
  expect(box()).toBeNull()
  await unmount(component!)
  host(status({ available: false }))
  await show()
  expect(box()).toBeNull()
  await unmount(component!)
  host(status({}))
  await show()
  expect(box()?.checked).toBe(false)
  expect(box()?.closest('label')?.textContent?.trim()).toBe(
    'OpenH264 Video Codec provided by Cisco Systems, Inc.',
  )
  expect(document.querySelector('h3')?.textContent).toBe('Video export')
  const licence = document.querySelector<HTMLAnchorElement>('a[data-openh264-licence]')!
  expect(licence.getAttribute('href')).toBe('licenses#openh264')
  expect(licence.target).toBe('_blank')
})

it('turning the switch on first asks to download from Cisco; Cancel makes no request', async () => {
  const calls = host(status({}))
  await show()
  fireEvent.click(box()!)
  await settle()
  expect(dialogs.confirm).toMatchObject({
    title: 'Download OpenH264 from Cisco?',
    message:
      'GladOffice will connect to ciscobinary.openh264.org and download Cisco’s H.264 encoder (about 0.6 MB) to export MP4. Nothing is sent except the app’s name and version.',
    confirm: 'Download',
  })
  expect(calls).toEqual(['status'])
  dialogs.confirm!.answer(false)
  await settle()
  expect(dialogs.confirm).toBeUndefined()
  expect(calls).toEqual(['status'])
  expect(box()?.checked).toBe(false)
  expect(statusLine()).toBeUndefined()
})

it('turning the switch on downloads and shows the version; off deletes', async () => {
  const calls = host(status({}))
  await show()
  fireEvent.click(box()!)
  await settle()
  dialogs.confirm!.answer(true)
  await settle()
  expect(calls).toEqual(['status', 'enable'])
  expect(box()?.checked).toBe(true)
  expect(statusLine()).toBe('Ready · version 2.7.0')
  fireEvent.click(box()!)
  await settle()
  expect(calls).toEqual(['status', 'enable', 'disable'])
  expect(box()?.checked).toBe(false)
})

it('a failed download names the reason and offers Try again', async () => {
  const calls = host(status({ on: true, error: 'Cisco’s download site could not be reached.' }), [
    status({ on: true, ready: true }),
  ])
  await show()
  expect(calls).toEqual(['status'])
  expect(statusLine()).toContain(
    'Could not download or load it: Cisco’s download site could not be reached.',
  )
  fireEvent.click(document.querySelector('[data-openh264-retry]')!)
  await settle()
  expect(calls).toEqual(['status', 'enable'])
  expect(statusLine()).toBe('Ready · version 2.7.0')
})

it('the Licence link opens the Licences page through the app', async () => {
  host(status({}))
  const opened: string[] = []
  fake.host!.licence = async (page) => void opened.push(page)
  await show()
  const licence = document.querySelector<HTMLAnchorElement>('a[data-openh264-licence]')!
  const click = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
  licence.dispatchEvent(click)
  expect(click.defaultPrevented).toBe(true)
  expect(opened).toEqual(['licenses'])
})

it('a first turning on that fails shows the reason and Try again', async () => {
  const calls = host(status({}))
  fake.host!.enable = async () => {
    calls.push('enable')
    throw new Error('No space left on device')
  }
  await show()
  fireEvent.click(box()!)
  await settle()
  dialogs.confirm!.answer(true)
  await settle()
  expect(statusLine()).toContain('Could not download or load it: Error: No space left on device')
  expect(document.querySelector('[data-openh264-retry]')).not.toBeNull()
})

it('Try again after a turning off that failed turns it off again, never on', async () => {
  const calls = host(status({ on: true, ready: true }))
  let failOff = true
  fake.host!.disable = async () => {
    calls.push('disable')
    if (failOff) throw new Error('libopenh264-2.7.0-linux64.8.so could not be deleted')
    return status({})
  }
  await show()
  fireEvent.click(box()!)
  await settle()
  expect(statusLine()).toContain('could not be deleted')
  failOff = false
  fireEvent.click(document.querySelector('[data-openh264-retry]')!)
  await settle()
  expect(calls).toEqual(['status', 'disable', 'disable'])
  expect(box()?.checked).toBe(false)
})

it('downloads the pinned version by itself when the switch is on but the file is not', async () => {
  const calls = host(status({ on: true }))
  await show()
  // a refresh, never `enable`: it cannot give consent back (Clear app data, a turning off)
  expect(calls).toEqual(['status', 'refresh'])
  expect(statusLine()).toBe('Ready · version 2.7.0')
})
