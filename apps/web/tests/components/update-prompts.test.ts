// SPDX-License-Identifier: Apache-2.0
// The desktop app's first-run update question and its Ask me prompt
// (docs/spec/desktop-electron.md, Updates: First run and Ask me). The app is faked at the
// platform's appCommand and onUpdateStatus, so these tests do not depend on the transport.
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount, type Component } from 'svelte'

const app = vi.hoisted(() => ({
  info: {} as Record<string, unknown>,
  calls: [] as [string, unknown][],
  listener: undefined as ((payload: unknown) => void) | undefined,
}))
vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<typeof import('@gladoffice/platform')>()),
  appCommand: async (command: string, args?: unknown) => {
    app.calls.push([command, args])
    if (command === 'updates_get') return app.info
    // the app saves the mode as the first-run question's answer
    if (command === 'updates_set_mode')
      app.info = { ...app.info, ...(args as object), answered: true }
    if (command === 'updates_install') return { state: 'downloading', version: '0.2.0' }
    return null
  },
  onUpdateStatus: async (listener: (payload: unknown) => void) => {
    app.listener = listener
  },
}))
vi.mock('@gladoffice/ai-web/settings', () => ({ forgetConfiguration: async () => ({}) }))

window.matchMedia ??= ((query: string) =>
  ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }) as unknown as MediaQueryList) as typeof window.matchMedia

const { default: UpdateSettingPrompt } =
  await import('../../src/components/UpdateSettingPrompt.svelte')
const { default: UpdateReadyPrompt } = await import('../../src/components/UpdateReadyPrompt.svelte')
const { default: AppUpdatesDialog } = await import('../../src/components/AppUpdatesDialog.svelte')
const { updatePrompts } = await import('../../src/lib/update-prompts.svelte')
const { askFirstRunIfUnanswered, followUpdates } = await import('../../src/lib/desktop-updates')
const { workspace } = await import('../../src/lib/workspace.svelte')
const { install } = await import('../../src/lib/install.svelte')

const mounted: ReturnType<typeof mount>[] = []
beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true
  }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false
    this.dispatchEvent(new Event('close'))
  }
})
afterEach(async () => {
  for (const component of mounted.splice(0)) await unmount(component)
  updatePrompts.firstRun = false
  updatePrompts.ready = undefined
  workspace.active = 'home'
  install.open = false
  app.calls = []
  document.body.replaceChildren()
})

const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve()
  await tick()
  flushSync()
}
const show = async (component: Component) => {
  mounted.push(mount(component, { target: document.body }))
  await settle()
}
const base = {
  version: '0.1.0',
  mode: 'auto',
  package: 'appimage',
  aptSource: false,
  answered: false,
  status: { state: 'idle' },
}
/** a start of the app: the page asks the app whether the question was answered */
const start = async (info: Record<string, unknown>) => {
  app.info = info
  await askFirstRunIfUnanswered(updatePrompts)
  await show(UpdateSettingPrompt)
}
const settingDialog = () => document.querySelector<HTMLDialogElement>('#update-setting-prompt')!
const readyDialog = () => document.querySelector<HTMLDialogElement>('#update-ready-prompt')!
const commands = (name: string) => app.calls.filter(([command]) => command === name)
const click = async (selector: string) => {
  document.querySelector<HTMLElement>(selector)!.click()
  await settle()
}

it('the first run asks how to update after Home shows, with automatic install preselected', async () => {
  workspace.active = 'tab-1'
  await start(base)
  expect(settingDialog().open).toBe(false)
  workspace.active = 'home'
  await settle()
  expect(settingDialog().open).toBe(true)
  expect(settingDialog().querySelector('h2')?.textContent).toBe('How should GladOffice update?')
  const choices = [...settingDialog().querySelectorAll<HTMLInputElement>('input[type=radio]')]
  expect(choices.map((input) => input.value)).toEqual(['auto', 'notify', 'off'])
  expect(choices.map((input) => input.checked)).toEqual([true, false, false])
  expect(settingDialog().textContent).toContain(
    'You can change this later in Download & storage › Updates.',
  )
  choices[1]!.click()
  await click('#update-setting-ok')
  expect(commands('updates_set_mode')).toEqual([['updates_set_mode', { mode: 'notify' }]])
  expect(settingDialog().open).toBe(false)
})

it('closing the first-run question leaves it unanswered and it asks again at the next start', async () => {
  await start(base)
  expect(settingDialog().open).toBe(true)
  await click('#update-setting-prompt [data-close]')
  expect(settingDialog().open).toBe(false)
  expect(commands('updates_set_mode')).toEqual([])
  // Home again in this run: asked once a run
  workspace.active = 'tab-1'
  await settle()
  workspace.active = 'home'
  await settle()
  expect(settingDialog().open).toBe(false)
  // the next start: still unanswered
  for (const component of mounted.splice(0)) await unmount(component)
  document.body.replaceChildren()
  await start(base)
  expect(settingDialog().open).toBe(true)
  // answered at an earlier start: never asked again
  for (const component of mounted.splice(0)) await unmount(component)
  document.body.replaceChildren()
  updatePrompts.firstRun = false
  await start({ ...base, answered: true })
  expect(settingDialog().open).toBe(false)
})

it('the first-run question is not shown for a .deb with our apt source or a Store install', async () => {
  await start({ ...base, package: 'deb', aptSource: true })
  expect(settingDialog().open).toBe(false)
  for (const component of mounted.splice(0)) await unmount(component)
  document.body.replaceChildren()
  await start({ ...base, package: 'store' })
  expect(settingDialog().open).toBe(false)
  // a .deb without our apt source checks by itself, so it asks
  for (const component of mounted.splice(0)) await unmount(component)
  document.body.replaceChildren()
  await start({ ...base, package: 'deb', aptSource: false })
  expect(settingDialog().open).toBe(true)
})

/** the app's own check found a version this package installs, with the setting Ask me */
const found = async (version = '0.2.0') => {
  const notices: unknown[] = []
  await followUpdates(updatePrompts, (line) => notices.push(line))
  await show(UpdateReadyPrompt)
  app.listener?.({ state: 'available', version, action: 'offer' })
  await settle()
  return notices
}

it("Ask me shows the new version with What's new, Update now and Later", async () => {
  const notices = await found()
  expect(notices).toEqual([])
  expect(readyDialog().open).toBe(true)
  expect(readyDialog().querySelector('h2')?.textContent).toBe(
    'GladOffice 0.2.0 is ready to update.',
  )
  const link = readyDialog().querySelector<HTMLAnchorElement>('#update-ready-whats-new')!
  expect(link.href).toBe('https://github.com/gladoffice/gladoffice/releases/tag/v0.2.0')
  expect(link.target).toBe('_blank')
  expect(link.rel).toBe('noopener noreferrer')
  expect(readyDialog().querySelector<HTMLInputElement>('#update-ready-stop')?.checked).toBe(false)
  expect(readyDialog().querySelector('#update-ready-later')?.textContent).toBe('Later')
  await click('#update-ready-now')
  expect(commands('updates_install')).toHaveLength(1)
  expect(commands('updates_set_mode')).toEqual([])
  expect(readyDialog().open).toBe(false)
  // a .deb without our apt source keeps the notice with Download
  app.listener?.({ state: 'available', version: '0.3.0', action: 'download' })
  await settle()
  expect(readyDialog().open).toBe(false)
  expect(notices).toHaveLength(1)
})

it('Later skips this version only', async () => {
  await found('0.2.0')
  await click('#update-ready-later')
  expect(commands('updates_skip')).toEqual([['updates_skip', { version: '0.2.0' }]])
  expect(commands('updates_install')).toEqual([])
  expect(commands('updates_set_mode')).toEqual([])
  expect(readyDialog().open).toBe(false)
  // a newer version is offered again
  app.listener?.({ state: 'available', version: '0.3.0', action: 'offer' })
  await settle()
  expect(readyDialog().open).toBe(true)
  expect(readyDialog().querySelector('h2')?.textContent).toContain('0.3.0')
  // closing it otherwise neither installs nor skips
  await click('#update-ready-prompt [data-close]')
  expect(commands('updates_skip')).toHaveLength(1)
  expect(commands('updates_install')).toEqual([])
})

it("Don't ask again turns checks off and says where to turn them back on", async () => {
  for (const button of ['#update-ready-later', '#update-ready-now']) {
    app.calls = []
    await found()
    await click('#update-ready-stop')
    await click(button)
    expect(commands('updates_set_mode')).toEqual([['updates_set_mode', { mode: 'off' }]])
    expect(commands(button.endsWith('now') ? 'updates_install' : 'updates_skip')).toHaveLength(1)
    expect(readyDialog().open).toBe(true)
    expect(readyDialog().querySelector('#update-ready-off')?.textContent?.trim()).toBe(
      'Updates are off. You can turn them back on in Download & storage › Updates.',
    )
    expect(readyDialog().querySelector('#update-ready-now')).toBeNull()
    await click('#update-ready-ok')
    expect(readyDialog().open).toBe(false)
    for (const component of mounted.splice(0)) await unmount(component)
    document.body.replaceChildren()
  }
})

it('the Updates and storage dialog keeps its three choices and answers the first-run question', async () => {
  workspace.active = 'tab-1'
  await start(base)
  install.open = true
  await show(AppUpdatesDialog)
  await settle()
  const modes = [...document.querySelectorAll<HTMLInputElement>('#app-updates-mode input')]
  expect(modes.map((input) => input.value)).toEqual(['auto', 'notify', 'off'])
  expect(modes.map((input) => input.parentElement?.textContent?.trim())).toEqual([
    'Check and install automatically',
    'Check and tell me',
    "Don't check",
  ])
  modes[2]!.click()
  await settle()
  expect(commands('updates_set_mode')).toEqual([['updates_set_mode', { mode: 'off' }]])
  install.open = false
  workspace.active = 'home'
  await settle()
  expect(settingDialog().open).toBe(false)
})
