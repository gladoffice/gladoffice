// SPDX-License-Identifier: Apache-2.0
// Settings › Offline use in the desktop app (docs/spec/desktop.md, Offline mode). The app is
// faked at the platform's appCommand and onOfflineStatus.
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'

const app = vi.hoisted(() => ({ refusal: '' as unknown }))
vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<typeof import('@gladoffice/platform')>()),
  appCommand: async (command: string) => {
    if (command === 'offline_status')
      return {
        essentials: { bytes: 2_000_000, kept: 0 },
        everything: { bytes: 9_000_000, kept: 0 },
        noNetwork: false,
        running: null,
        received: 0,
        missing: 0,
        failed: 0,
      }
    if (command === 'offline_download') throw app.refusal
    return null
  },
  onOfflineStatus: () => () => {},
}))

const { default: OfflineSettings } = await import('../../src/components/OfflineSettings.svelte')

let mounted: ReturnType<typeof mount> | undefined
afterEach(async () => {
  if (mounted) await unmount(mounted)
  mounted = undefined
  document.body.replaceChildren()
})

async function stoppedText(refusal: unknown): Promise<string> {
  app.refusal = refusal
  mounted = mount(OfflineSettings, { target: document.body })
  await vi.waitFor(() =>
    expect(document.querySelector('[data-tier="essentials"] button')).not.toBeNull(),
  )
  document.querySelector<HTMLButtonElement>('[data-tier="essentials"] button')!.click()
  await vi.waitFor(() => expect(document.querySelector('[role="alert"]')).not.toBeNull())
  flushSync()
  return document.querySelector('[role="alert"]')!.textContent ?? ''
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
