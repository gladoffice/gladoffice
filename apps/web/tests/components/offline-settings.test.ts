// SPDX-License-Identifier: Apache-2.0
// Settings › Offline use in the desktop app (docs/spec/desktop.md, Offline mode). The app is
// faked at the platform's appCommand and onOfflineStatus.
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'

interface Status {
  essentials: { bytes: number; kept: number }
  everything: { bytes: number; kept: number }
  noNetwork: boolean
  running: 'essentials' | 'everything' | null
  received: number
  missing: number
  failed: number
}

const idle = (): Status => ({
  essentials: { bytes: 2_000_000, kept: 0 },
  everything: { bytes: 9_000_000, kept: 0 },
  noNetwork: false,
  running: null,
  received: 0,
  missing: 0,
  failed: 0,
})

const app = vi.hoisted(() => ({
  refusal: '' as unknown,
  status: undefined as unknown,
  sent: [] as [string, unknown][],
  push: undefined as ((status: unknown) => void) | undefined,
}))
vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<typeof import('@gladoffice/platform')>()),
  appCommand: async (command: string, args?: unknown) => {
    app.sent.push([command, args])
    if (command === 'offline_status') return app.status
    if (command === 'offline_download' && app.refusal) throw app.refusal
    return null
  },
  onOfflineStatus: (listen: (status: unknown) => void) => {
    app.push = listen
    return () => (app.push = undefined)
  },
}))

const { default: OfflineSettings } = await import('../../src/components/OfflineSettings.svelte')

let mounted: ReturnType<typeof mount> | undefined
afterEach(async () => {
  if (mounted) await unmount(mounted)
  mounted = undefined
  document.body.replaceChildren()
  app.refusal = ''
  app.sent = []
})

const $ = <T extends Element = HTMLElement>(selector: string) =>
  document.querySelector<T & HTMLElement>(selector)
const button = (tier: string) => $<HTMLButtonElement>(`[data-tier="${tier}"] button`)!
const commands = () => app.sent.map(([command]) => command).filter((c) => c !== 'offline_status')

/** the section, shown once the main process answered `status` */
async function open(status: Status = idle()): Promise<void> {
  app.status = status
  mounted = mount(OfflineSettings, { target: document.body })
  await vi.waitFor(() => expect(button('essentials')).not.toBeNull())
  flushSync()
}

/** the main process says the status has changed */
function push(status: Status): void {
  app.push!(status)
  flushSync()
}

async function stoppedText(refusal: unknown): Promise<string> {
  app.refusal = refusal
  await open()
  button('essentials').click()
  await vi.waitFor(() => expect($('[role="alert"]')).not.toBeNull())
  flushSync()
  return $('[role="alert"]')!.textContent ?? ''
}

it("a stopped download says why in the page's words", async () => {
  const space = await stoppedText('no-space:1500000')
  expect(space).toBe('Not enough free disk space: 1.4 MB more is needed.')
  await unmount(mounted!)
  mounted = undefined
  document.body.replaceChildren()
  // anything else the main process says stays out of the page
  const other = await stoppedText('EACCES: permission denied, statfs /x')
  expect(other).toBe('The download stopped. Try again later.')
})

it('each choice shows what is kept of its size and downloads its own tier', async () => {
  await open({ ...idle(), essentials: { bytes: 2_000_000, kept: 500_000 } })
  expect($('[data-tier="essentials"] small')!.textContent).toBe(
    '488.3 kB of 1.9 MB on this computer',
  )
  expect($('[data-tier="everything"] small')!.textContent).toBe('0 byte of 8.6 MB on this computer')
  button('essentials').click()
  await vi.waitFor(() => expect(commands()).toEqual(['offline_download']))
  expect(app.sent.at(-1)).toEqual(['offline_download', { tier: 'essentials' }])
  button('everything').click()
  await vi.waitFor(() => expect(commands()).toEqual(['offline_download', 'offline_download']))
  expect(app.sent.at(-1)).toEqual(['offline_download', { tier: 'everything' }])
  // a tier already kept in full has nothing left to download
  push({ ...idle(), essentials: { bytes: 2_000_000, kept: 2_000_000 } })
  expect(button('essentials').disabled).toBe(true)
  expect(button('everything').disabled).toBe(false)
})

it('a running download shows its progress and Pause, and no second download starts', async () => {
  await open()
  expect($('.offline-progress')).toBeNull()
  push({ ...idle(), running: 'essentials', received: 1_048_576, missing: 2_097_152 })
  const bar = $<HTMLProgressElement>('.offline-progress progress')!
  expect([bar.value, bar.max]).toEqual([1_048_576, 2_097_152])
  expect($('.offline-progress span')!.textContent).toBe('Downloading 1.0 MB of 2.0 MB')
  expect(button('essentials').disabled).toBe(true)
  expect(button('everything').disabled).toBe(true)
  $<HTMLButtonElement>('.offline-progress button')!.click()
  expect(commands()).toEqual(['offline_pause'])
  // paused: the progress goes, the files that failed are counted
  push({ ...idle(), failed: 3 })
  expect($('.offline-progress')).toBeNull()
  expect($('[role="alert"]')!.textContent).toBe(
    '3 files could not be downloaded or did not match their check.',
  )
  expect(button('essentials').disabled).toBe(false)
})

it('a screen reader hears where a download begins and where it ends, not each file', async () => {
  await open()
  const said = $('[role="status"]')!
  expect(said.textContent!.trim()).toBe('')
  const running = { ...idle(), running: 'essentials', missing: 2_097_152 } as const
  push({ ...running, received: 1_048_576 })
  expect(said.textContent).toContain('Downloading 1.0 MB of 2.0 MB')
  push({ ...running, received: 2_000_000 })
  expect(said.textContent).toContain('Downloading 1.0 MB of 2.0 MB')
  expect($('[aria-live]')).toBeNull()
  push({ ...idle(), essentials: { bytes: 2_000_000, kept: 2_000_000 } })
  expect(said.textContent).toContain('1.9 MB of 1.9 MB on this computer')
})

it('the no-network switch shows the kept state, is sent as it changes and stops downloads', async () => {
  await open()
  const box = $<HTMLInputElement>('#settings-offline-no-network')!
  expect(box.checked).toBe(false)
  box.click()
  expect(app.sent.at(-1)).toEqual(['offline_set_no_network', { on: true }])
  push({ ...idle(), noNetwork: true })
  expect(box.checked).toBe(true)
  expect(button('essentials').disabled).toBe(true)
  expect(button('everything').disabled).toBe(true)
})

it('Remove offline copy shows only when files are kept, and asks the main process', async () => {
  await open()
  expect($('#settings-offline-remove')).toBeNull()
  push({ ...idle(), everything: { bytes: 9_000_000, kept: 1_000 } })
  $<HTMLButtonElement>('#settings-offline-remove')!.click()
  expect(commands()).toEqual(['offline_remove'])
})
