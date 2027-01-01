// SPDX-License-Identifier: Apache-2.0
// The Settings dialog (docs/spec/shell.md, Settings).
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { fireEvent } from '@testing-library/dom'
import { flushSync, mount, tick, unmount } from 'svelte'

const app = vi.hoisted(() => ({ value: undefined as string | undefined }))
vi.mock('@gladoffice/platform', async (original) => {
  const real = await original<typeof import('@gladoffice/platform')>()
  return {
    ...real,
    platform: new Proxy(real.platform, {
      get: (target, key) => (key === 'app' ? app.value : Reflect.get(target, key)),
    }),
    // the desktop dialog shows Offline use, which asks a main process this page does not have
    // (offline-settings.test.ts tests its answers)
    appCommand: () => new Promise(() => {}),
    onOfflineStatus: () => () => {},
  }
})
window.matchMedia ??= ((query: string) =>
  ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }) as unknown as MediaQueryList) as typeof window.matchMedia

const { default: SettingsDialog } = await import('../../src/components/SettingsDialog.svelte')
const { ui } = await import('../../src/lib/ui.svelte')
const { setSetting } = await import('../../src/settings/store')
const { notices } = await import('../../src/lib/notices.svelte')
const { followMotionLevel, markMotionLevel } = await import('@gladoffice/platform/motion-level')
const { applyOnScreen } = await import('../../src/settings/transfer-app')
const { readHomeLayout, writeHomeLayout } = await import('../../src/home-layout')

let component: ReturnType<typeof mount> | undefined
beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true
  }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false
    this.dispatchEvent(new Event('close'))
  }
})
beforeEach(() => {
  localStorage.clear()
  // no Motion choice made in this page yet
  markMotionLevel(null)
  app.value = undefined
  notices.splice(0)
})
afterEach(async () => {
  for (const name of ['middleClickInBrowser', 'homeHeading', 'homeDescriptions'] as const)
    setSetting(name, name !== 'middleClickInBrowser')
  if (component) await unmount(component)
  component = undefined
  ui.settingsOpen = false
  document.body.replaceChildren()
})
async function open() {
  ui.settingsOpen = true
  component = mount(SettingsDialog, { target: document.body })
  await tick()
  flushSync()
  return document.getElementById('settings-dialog') as HTMLDialogElement
}
const box = (id: string) => document.getElementById(id) as HTMLInputElement
/** the Motion Select's trigger, whose `value` is the chosen level */
const motionSelect = () => document.getElementById('settings-motion') as HTMLButtonElement
/** the Motion list's rows; opens the list */
function motionRows(): HTMLElement[] {
  if (motionSelect().getAttribute('aria-expanded') !== 'true') motionSelect().click()
  flushSync()
  return [...document.querySelectorAll<HTMLElement>('[role="option"]')]
}
/** picks a Motion level as the user does: open the list, click its row */
function pickMotion(value: string) {
  motionRows()
    .find((row) => row.dataset.value === value)!
    .click()
  flushSync()
}

it('the Settings dialog lists Links and Home and applies each change at once', async () => {
  const dialog = await open()
  expect(dialog.open).toBe(true)
  expect(dialog.classList.contains('gladoffice-dialog')).toBe(true)
  expect(document.getElementById('settings-title')?.textContent).toBe('Settings')
  // the defaults
  expect(box('settings-middle-click').checked).toBe(false)
  expect(box('settings-home-heading').checked).toBe(true)
  expect(box('settings-home-descriptions').checked).toBe(true)
  expect(box('settings-middle-click').closest('label')?.textContent).toBe(
    'Open links in a new browser tab on middle click',
  )
  fireEvent.click(box('settings-middle-click'))
  fireEvent.click(box('settings-home-heading'))
  fireEvent.click(box('settings-home-descriptions'))
  expect([ui.homeHeading, ui.homeDescriptions]).toEqual([false, false])
  expect(localStorage.getItem('gladoffice.shell.middleClick')).toBe('browser')
  // the close button closes it
  fireEvent.click(dialog.querySelector('.gladoffice-dialog-close')!)
  flushSync()
  expect(ui.settingsOpen).toBe(false)
})

it('settings sections are Home, Links, Comments, Region, Motion, Back up', async () => {
  const dialog = await open()
  expect([...dialog.querySelectorAll('h3')].map((h) => h.textContent)).toEqual([
    'Home',
    'Links',
    'Comments',
    'Region',
    'Motion',
    'Back up',
  ])
})

it('the desktop app has no Links section', async () => {
  app.value = 'desktop'
  const dialog = await open()
  expect(document.getElementById('settings-middle-click')).toBeNull()
  expect([...dialog.querySelectorAll('h3')].map((h) => h.textContent)).toEqual([
    'Home',
    'Comments',
    'Region',
    'Motion',
    'Back up',
  ])
})

it('Name on comments and Motion are stored at once and Follow the system stores nothing', async () => {
  localStorage.setItem('gladoffice.ui.userName', 'Ada')
  await open()
  const name = box('settings-name')
  // styled as the fields beside it
  expect(name.closest('.gladoffice-form')).not.toBeNull()
  expect(name.closest('label')?.textContent).toBe('Name on comments')
  expect(name.value).toBe('Ada')
  name.value = 'Grace'
  fireEvent.input(name)
  expect(localStorage.getItem('gladoffice.ui.userName')).toBe('Grace')

  pickMotion('reduced')
  expect(localStorage.getItem('gladoffice.ui.motion')).toBe('reduced')
  pickMotion('system')
  expect(localStorage.getItem('gladoffice.ui.motion')).toBeNull()
})

it('motion is a select with the same choices', async () => {
  localStorage.setItem('gladoffice.ui.motion', 'off')
  await open()
  const motion = motionSelect()
  // the shared Select (shell.md, UI consistency: Selects are our own)
  expect(motion.getAttribute('role')).toBe('combobox')
  expect(document.querySelectorAll('input[type=radio]')).toHaveLength(0)
  // named by its section's heading
  expect(document.getElementById(motion.getAttribute('aria-labelledby')!)?.textContent).toBe(
    'Motion',
  )
  expect(motionRows().map((row) => [row.dataset.value, row.textContent?.trim()])).toEqual([
    ['system', 'Follow the system'],
    ['full', 'Full motion'],
    ['reduced', 'Reduced motion'],
    ['off', 'No motion'],
  ])
  // the stored choice is the selected one
  expect(motion.value).toBe('off')
})

// docs/spec/shell.md, Settings › Region
it('Region lists named regions and stores only a change from the default', async () => {
  vi.stubGlobal('navigator', { ...navigator, languages: ['en-GB', 'en'] })
  try {
    await open()
    const select = document.getElementById('settings-region') as HTMLButtonElement
    expect(document.getElementById(select.getAttribute('aria-labelledby')!)?.textContent).toBe(
      'Region',
    )
    expect(select.value).toBe('GB')
    select.click()
    flushSync()
    const rows = [...document.querySelectorAll<HTMLElement>('[role="option"]')]
    const names = rows.map((row) => row.textContent?.trim() ?? '')
    expect(names).toContain('Switzerland')
    expect(names).not.toContain('European Union')
    for (const name of ['Mainland China', 'Taiwan', 'Hong Kong', 'Macau'])
      expect(names).toContain(name)
    expect(names.filter((name) => /^China|SAR/.test(name))).toEqual([])
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en')))
    rows.find((row) => row.dataset.value === 'CH')!.click()
    flushSync()
    expect(localStorage.getItem('gladoffice.ui.region')).toBe('CH')
    select.click()
    flushSync()
    document.querySelector<HTMLElement>('[role="option"][data-value="GB"]')!.click()
    flushSync()
    expect(localStorage.getItem('gladoffice.ui.region')).toBeNull()
    // an import while it is open shows at once
    localStorage.setItem('gladoffice.ui.region', 'FR')
    await applyOnScreen(['settings'])
    flushSync()
    expect(select.value).toBe('FR')
    // and one while it was closed when it opens again
    ui.settingsOpen = false
    flushSync()
    localStorage.setItem('gladoffice.ui.region', 'DE')
    ui.settingsOpen = true
    flushSync()
    expect(select.value).toBe('DE')
  } finally {
    vi.unstubAllGlobals()
  }
})

// docs/spec/shell.md, Settings › Region
it('Region and Default paper follow another tab, and an import drops a Region choice storage refused', async () => {
  vi.stubGlobal('navigator', { ...navigator, languages: ['en-GB', 'en'] })
  try {
    await open()
    const regionSelect = document.getElementById('settings-region') as HTMLButtonElement
    const paperSelect = document.getElementById('settings-paper') as HTMLButtonElement
    // another tab imports a backup that changes only the Region and the paper
    localStorage.setItem('gladoffice.ui.region', 'FR')
    window.dispatchEvent(new StorageEvent('storage', { key: 'gladoffice.ui.region' }))
    localStorage.setItem('gladoffice.docs.defaultPaper', 'a5')
    window.dispatchEvent(new StorageEvent('storage', { key: 'gladoffice.docs.defaultPaper' }))
    flushSync()
    expect([regionSelect.value, paperSelect.value]).toEqual(['FR', 'a5'])
    // a choice storage refused earlier in the visit, then a backup with Region default
    document.documentElement.dataset.region = 'CH'
    localStorage.removeItem('gladoffice.ui.region')
    await applyOnScreen(['settings'])
    flushSync()
    expect(document.documentElement.dataset.region).toBeUndefined()
    expect(regionSelect.value).toBe('GB')
  } finally {
    delete document.documentElement.dataset.region
    vi.unstubAllGlobals()
  }
})

// docs/spec/shell.md, Settings › Region
it('Default paper (Docs) starts with Region default and stores only a chosen size', async () => {
  await open()
  const select = document.getElementById('settings-paper') as HTMLButtonElement
  expect(document.getElementById(select.getAttribute('aria-labelledby')!)?.textContent).toBe(
    'Default paper (Docs)',
  )
  expect(select.value).toBe('')
  select.click()
  flushSync()
  const rows = [...document.querySelectorAll<HTMLElement>('[role="option"]')]
  expect(rows.slice(0, 3).map((row) => row.textContent?.trim())).toEqual([
    'Region default',
    'Letter',
    'Legal',
  ])
  rows.find((row) => row.dataset.value === 'a5')!.click()
  flushSync()
  expect(localStorage.getItem('gladoffice.docs.defaultPaper')).toBe('a5')
  select.click()
  flushSync()
  document.querySelector<HTMLElement>('[role="option"][data-value=""]')!.click()
  flushSync()
  expect(localStorage.getItem('gladoffice.docs.defaultPaper')).toBeNull()
})

// docs/spec/shell.md, Icon hover motion
it('the Motion choice shown follows an import or another tab while the dialog is open', async () => {
  followMotionLevel()
  await open()
  const motion = motionSelect()
  // chosen here first
  pickMotion('full')
  expect(document.documentElement.dataset.motion).toBe('full')
  // then another tab of this origin stores No motion
  localStorage.setItem('gladoffice.ui.motion', 'off')
  window.dispatchEvent(new StorageEvent('storage', { key: 'gladoffice.ui.motion' }))
  flushSync()
  expect(motion.value).toBe('off')
  expect(document.documentElement.dataset.motion).toBe('off')
  // and an imported backup brings Reduced motion
  localStorage.setItem('gladoffice.ui.motion', 'reduced')
  await applyOnScreen(['settings'])
  flushSync()
  expect(motion.value).toBe('reduced')
})

it('Motion can be chosen when the browser refuses its storage altogether', async () => {
  const refuse = vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
    throw new DOMException('The operation is insecure.', 'SecurityError')
  })
  try {
    await open()
    pickMotion('off')
    expect(document.documentElement.dataset.motion).toBe('off')
  } finally {
    refuse.mockRestore()
  }
})

it('Restore default Home layout resets the layout and Undo brings it back', async () => {
  const moved = { ...readHomeLayout(), hidden: ['docs' as const] }
  writeHomeLayout(moved)
  const stored = localStorage.getItem('gladoffice.home.layout')
  const before = ui.homeLayout
  await open()
  fireEvent.click(document.getElementById('settings-restore-layout')!)
  expect(localStorage.getItem('gladoffice.home.layout')).toBeNull()
  expect(readHomeLayout().hidden).toEqual([])
  expect(ui.homeLayout).toBe(before + 1)
  const notice = notices.at(-1)!
  expect(typeof notice.message === 'function' ? notice.message() : notice.message).toBe(
    'Home layout restored.',
  )
  const undo = notice.actions[0]!
  expect(typeof undo.label === 'function' ? undo.label() : undo.label).toBe('Undo')
  ;(undo as { run(): void }).run()
  expect(localStorage.getItem('gladoffice.home.layout')).toBe(stored)
  expect(ui.homeLayout).toBe(before + 2)
})
