// SPDX-License-Identifier: Apache-2.0
// Updates and storage, the desktop app's place of the Install dialog
// (docs/spec/desktop.md, Updates and storage).
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'

// the AI key's own removal (docs/spec/ai.md, Keys stay in the shell: one keychain queue)
const ai = vi.hoisted(() => ({ forget: vi.fn(async () => ({})) }))
vi.mock('@gladoffice/ai-web/settings', () => ({ forgetConfiguration: ai.forget }))
// no other window: Clear all data is refused while one shows unsaved work or cannot be asked
vi.mock('../../src/lib/workspace/file-lock', () => ({ unsavedInOtherWindows: async () => false }))

// the shell's theme and narrow-window code read media queries when they load
window.matchMedia ??= ((query: string) =>
  ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }) as unknown as MediaQueryList) as typeof window.matchMedia

const { default: AppUpdatesDialog } = await import('../../src/components/AppUpdatesDialog.svelte')
const { install } = await import('../../src/lib/install.svelte')

let component: ReturnType<typeof mount> | undefined
beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true
  }
})
afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  install.open = false
  document.body.replaceChildren()
  delete (globalThis as Record<string, unknown>).gladofficeDesktop
})

/** A fake app (Electron's preload): answers the Updates and storage commands and records them. */
function fakeApp(info: Record<string, unknown>) {
  const state = { calls: [] as [string, unknown][], cached: 50 * 1024 * 1024 }
  ;(globalThis as Record<string, unknown>).gladofficeDesktop = {
    async invoke(command: string, args: unknown) {
      state.calls.push([command, args])
      if (command === 'updates_get') return info
      if (command === 'updates_check')
        return { state: 'available', version: '0.2.0', action: 'offer' }
      if (command === 'updates_install') return { state: 'downloading', version: '0.2.0' }
      if (command === 'app_storage') return { used: 300 * 1024 * 1024, cached: state.cached }
      if (command === 'clear_web_cache') state.cached = 0
      return null
    },
    on: () => () => undefined,
  }
  return state
}
const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve()
  await tick()
  flushSync()
}
const open = async () => {
  install.open = true
  component = mount(AppUpdatesDialog, { target: document.body })
  await settle()
  await settle()
}
const base = {
  version: '0.1.0',
  mode: 'auto',
  package: 'appimage',
  aptSource: false,
  status: { state: 'idle' },
}

it('Updates and storage shows the version, the update setting and how to uninstall this package', async () => {
  fakeApp(base)
  await open()
  // named as the browser's Download & storage (owner decision, 2026-11-20)
  expect(document.querySelector('#app-updates-title')?.textContent).toBe('Updates & storage')
  expect(document.querySelector('#app-updates-version')?.textContent).toContain('GladOffice 0.1.0')
  const modes = [...document.querySelectorAll<HTMLInputElement>('#app-updates-mode input')]
  expect(modes.map((input) => [input.value, input.checked])).toEqual([
    ['auto', true],
    ['notify', false],
    ['off', false],
  ])
  const steps = [...document.querySelectorAll('#app-uninstall li')].map((li) =>
    li.getAttribute('data-step'),
  )
  expect(steps).toEqual(['appimage'])
  expect(document.querySelector('#install-storage')?.textContent).toContain('300')
  expect(document.querySelector('#install-table')).toBeNull()
})

it('a .deb install names apt for uninstalling and its system updater for updates', async () => {
  fakeApp({ ...base, package: 'deb', aptSource: true })
  await open()
  expect(document.querySelector('#app-uninstall li')?.textContent).toContain(
    'sudo apt remove gladoffice',
  )
  expect(document.querySelector('#app-updates-deb')?.textContent).toContain('software updater')
})

it('an .rpm install names dnf for uninstalling, and a new version leads to its download', async () => {
  fakeApp({ ...base, package: 'rpm' })
  await open()
  const steps = [...document.querySelectorAll<HTMLElement>('#app-uninstall li')]
  expect(steps.map((li) => li.textContent!.trim())).toEqual([
    'Linux (.rpm): run sudo dnf remove gladoffice in a terminal.',
  ])
  expect(document.querySelector('#app-updates-rpm')?.textContent).toContain('links its download')
})

it('a Flatpak names flatpak for uninstalling and the system updater in place of the choices', async () => {
  fakeApp({ ...base, package: 'flatpak' })
  await open()
  expect(document.querySelector('#app-uninstall code')?.textContent).toBe(
    'flatpak uninstall com.gladoffice.GladOffice',
  )
  expect(document.querySelectorAll('#app-updates-mode input')).toHaveLength(0)
  expect(document.querySelector('#app-updates-flatpak')?.textContent?.trim()).toBe(
    "Installed from the Flatpak package: your system's software updater installs new versions.",
  )
})

it('a Store install names Windows for uninstalling and the Store for updates', async () => {
  // the Microsoft Store's MSIX (docs/spec/desktop.md, Microsoft Store package): the Store
  // updates it, so one line takes the place of the three update choices
  fakeApp({ ...base, package: 'store' })
  await open()
  const steps = [...document.querySelectorAll('#app-uninstall li')]
  expect(steps.map((li) => li.getAttribute('data-step'))).toEqual(['store'])
  expect(steps[0]?.textContent).toContain('Settings › Apps › Installed apps')
  expect(document.querySelector('#app-updates-deb')).toBeNull()
  expect(document.querySelectorAll('#app-updates-mode input')).toHaveLength(0)
  expect(document.querySelector('#app-updates-store')?.textContent).toBe(
    'Updated automatically by the Microsoft Store',
  )
  // the check button stays
  expect(document.querySelector('#app-updates-check')).not.toBeNull()
})

it('a macOS install shows its own uninstall step, and a new version leads to its download', async () => {
  const status = { state: 'available', version: '0.2.0', action: 'download' }
  fakeApp({ ...base, package: 'dmg', status })
  await open()
  const steps = [...document.querySelectorAll<HTMLElement>('#app-uninstall li')]
  expect(steps.map((li) => li.dataset.step)).toEqual(['dmg'])
  expect(steps[0]!.textContent).toContain('to the Trash')
  expect(document.querySelector('#app-updates-dmg')?.textContent).toContain('links its download')
  expect(document.querySelectorAll('#app-updates-mode input')).toHaveLength(3)
  expect(document.querySelector('#app-updates-action')?.textContent).toBe('Download')
})

it('the update setting and a check for updates go to the app, and an update found can be installed', async () => {
  const app = fakeApp(base)
  await open()
  const notify = document.querySelector<HTMLInputElement>('#app-updates-mode input[value=notify]')!
  notify.click()
  await settle()
  expect(app.calls).toContainEqual(['updates_set_mode', { mode: 'notify' }])
  document.querySelector<HTMLButtonElement>('#app-updates-check')!.click()
  await settle()
  expect(document.querySelector('#app-updates-status')?.textContent).toContain(
    'GladOffice 0.2.0 is available.',
  )
  document.querySelector<HTMLButtonElement>('#app-updates-action')!.click()
  await settle()
  expect(app.calls.map(([command]) => command)).toContain('updates_install')
  expect(document.querySelector('#app-updates-status')?.textContent).toContain(
    'Downloading GladOffice 0.2.0',
  )
})

it('Clear all data forgets the AI key through the settings first, and says when it could not', async () => {
  const app = fakeApp(base)
  // the key's removal is queued behind a keychain write still in flight, and fails
  ai.forget.mockImplementation(async () => {
    app.calls.push(['forget', null])
    return { warning: 'The previously saved key may remain.' }
  })
  await open()
  document.querySelector<HTMLButtonElement>('#install-clear-all')!.click()
  await settle()
  document.querySelector<HTMLButtonElement>('#install-clear-all-confirm-button')!.click()
  // the other windows are asked, then the settings module loads: two dynamic imports
  await vi.waitFor(() => expect(ai.forget).toHaveBeenCalled())
  await settle()
  const commands = app.calls.map(([command]) => command)
  expect(commands[commands.indexOf('forget')]).toBe('forget')
  // the app's own clearing never runs ahead of it, and the failure is said
  expect(commands).not.toContain('clear_app_data')
  // in the desktop's own words: the keychain entry, not site data
  expect(document.querySelector('#install-clear-all-error')?.textContent).toContain(
    'Remove the GladOffice entry in your keychain app',
  )
})

it('clearing cached files asks the app and says how much it freed', async () => {
  const app = fakeApp(base)
  await open()
  const button = document.querySelector<HTMLButtonElement>('#install-clear-offline')!
  expect(button.textContent).toContain('Clear cached templates, fonts, images and music')
  button.click()
  await settle()
  await settle()
  expect(app.calls.map(([command]) => command)).toContain('clear_web_cache')
  expect(document.querySelector('#install-cleared')?.textContent).toMatch(/Freed about 50/)
})
