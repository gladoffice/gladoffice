// SPDX-License-Identifier: Apache-2.0
// Copy error details where the user meets an error (docs/spec/quality.md, Bug reports):
// the failure panel, error notices and the crash panel. Copying only fills the clipboard.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fireEvent, within } from '@testing-library/dom'
import { flushSync, mount, unmount } from 'svelte'

vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  platform: {},
}))
vi.mock('../../src/lib/theme.svelte', () => ({ theme: { choice: 'light', effective: 'light' } }))
vi.mock('../../src/lib/dialogs.svelte', () => ({}))
vi.mock('../../src/lib/ui.svelte', () => ({ ui: {} }))
vi.mock('../../src/i18n/runtime.svelte', () => ({
  t: (key: string, params?: Record<string, string>) =>
    params ? `${key} ${JSON.stringify(params)}` : key,
  currentLang: () => 'de',
}))
vi.mock('../../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))

const { Tab, workspace } = await import('../../src/lib/workspace.svelte')
const { notices, notify } = await import('../../src/lib/notices.svelte')
const { default: EditorPanel } = await import('../../src/components/EditorPanel.svelte')
const { default: Notices } = await import('../../src/components/Notices.svelte')
const { default: CrashHarness } = await import('./CrashHarness.svelte')
const { broken } = await import('./Broken.svelte')

let component: ReturnType<typeof mount> | undefined
let clipboard: string[]
beforeEach(() => {
  clipboard = []
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async (text: string) => void clipboard.push(text) },
  })
  notices.splice(0)
})
afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

it('a known browser limit shows the plain heading and no Try again or bug report', () => {
  const tab = new Tab('t9', 'picture', 'shelf.heic', undefined, false)
  tab.failure = 'This browser cannot open HEIC images. Open the image in Safari.'
  tab.failureLimit = true
  workspace.active = tab.id
  component = mount(EditorPanel, { target: document.body, props: { tab } })
  flushSync()
  const panel = within(document.body)
  expect(panel.getByRole('heading').textContent).toBe('browserCannotOpenTitle {"name":"shelf.heic"}')
  expect(panel.getByText(/Open the image in Safari/)).toBeTruthy()
  expect(panel.queryByRole('button', { name: 'tryAgain' })).toBeNull()
  expect(panel.queryByRole('button', { name: 'copyErrorDetails' })).toBeNull()
  expect(panel.queryByRole('link', { name: 'githubIssues' })).toBeNull()
})

it("the failure panel copies an error report with the editor's stack", async () => {
  const tab = new Tab('t1', 'sheets', 'Q3.xlsx', undefined, false)
  tab.failure = 'The workbook could not be read.'
  tab.failureStack = 'Error: The workbook could not be read.\n    at open (sheets.js:4:2)'
  workspace.active = tab.id
  component = mount(EditorPanel, { target: document.body, props: { tab } })
  flushSync()
  const panel = within(document.body)
  expect(panel.getByRole('link', { name: 'githubIssues' }).getAttribute('href')).toBe(
    'https://github.com/gladoffice/gladoffice/issues',
  )
  const issues = panel.getByRole('link', { name: 'githubIssues' }) as HTMLAnchorElement
  expect(issues.target).toBe('_blank')
  expect([...issues.relList]).toEqual(['noopener', 'noreferrer'])
  expect(panel.getByRole('link', { name: 'contact@gladoffice.com' }).getAttribute('href')).toBe(
    'mailto:contact@gladoffice.com',
  )
  await fireEvent.click(panel.getByRole('button', { name: 'copyErrorDetails' }))
  await vi.waitFor(() => expect(clipboard).toHaveLength(1))
  const report = clipboard[0]!
  expect(report).toContain('Editor: sheets')
  expect(report).toContain('Language: de')
  expect(report).toContain(`Browser: ${navigator.userAgent}`)
  expect(report).toContain('Error: The workbook could not be read.')
  expect(report).toContain('at open (sheets.js:4:2)')
  // the shell confirms the copy and names where to send it
  await vi.waitFor(() => expect(notices.at(-1)?.actions).toHaveLength(1))
  const confirmation = notices.at(-1)!
  expect(typeof confirmation.message === 'function' && confirmation.message()).toContain(
    'errorDetailsCopied',
  )
})

it('an error notice offers Copy error details; a status notice does not', async () => {
  component = mount(Notices, { target: document.body })
  notify('Saved', false)
  notify(() => 'Could not save “Plan.docx”: disk full', true)
  flushSync()
  const [status, error] = document.querySelectorAll<HTMLElement>('.notice')
  expect(within(status!).queryByRole('button', { name: 'copyErrorDetails' })).toBeNull()
  await fireEvent.click(within(error!).getByRole('button', { name: 'copyErrorDetails' }))
  await vi.waitFor(() => expect(clipboard).toHaveLength(1))
  expect(clipboard[0]).toContain('Error: Could not save “Plan.docx”: disk full')
  expect(clipboard[0]).toContain('Editor: shell')
})

it('the copied-report notice links to the GitHub issues in a new tab', async () => {
  component = mount(Notices, { target: document.body })
  const { errorDetailsCopied } = await import('../../src/lib/bug-report')
  errorDetailsCopied(true)
  flushSync()
  const link = within(document.body).getByRole('link', { name: 'openIssues' }) as HTMLAnchorElement
  expect(link.getAttribute('href')).toBe('https://github.com/gladoffice/gladoffice/issues')
  expect(link.target).toBe('_blank')
  expect([...link.relList]).toEqual(['noopener', 'noreferrer'])
  expect(within(document.body).queryByRole('button', { name: 'openIssues' })).toBeNull()
  // following it leaves the notice
  link.addEventListener('click', (event) => event.preventDefault())
  await fireEvent.click(link)
  expect(notices).toHaveLength(0)
})

it('says so when the clipboard refuses, still naming where to send it', async () => {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async () => Promise.reject(new Error('denied')) },
  })
  Object.defineProperty(document, 'execCommand', { configurable: true, value: () => false })
  const { copyErrorDetails } = await import('../../src/lib/bug-report')
  expect(await copyErrorDetails({ message: 'x' })).toBe(false)
  const message = notices.at(-1)!.message
  expect(typeof message === 'function' && message()).toContain(
    'errorDetailsCopyFailed {"email":"contact@gladoffice.com"}',
  )
})

it('a crashed part of the shell shows the crash panel and recovers with Try again', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  broken.on = true
  component = mount(CrashHarness, { target: document.body })
  flushSync()
  const view = within(document.body)
  const alert = view.getByRole('alert')
  expect(alert.textContent).toContain('crashTitle')
  expect(alert.textContent).toContain('The template shelf broke')
  await fireEvent.click(view.getByRole('button', { name: 'copyErrorDetails' }))
  await vi.waitFor(() => expect(clipboard[0]).toContain('Error: The template shelf broke'))
  broken.on = false
  await fireEvent.click(view.getByRole('button', { name: 'tryAgain' }))
  flushSync()
  expect(view.queryByRole('alert')).toBeNull()
  expect(document.body.textContent).toContain('Home works')
})
