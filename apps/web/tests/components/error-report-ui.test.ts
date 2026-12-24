// SPDX-License-Identifier: Apache-2.0
// Report on GitHub where the user meets an error (docs/spec/quality.md, Bug reports):
// the failure panel, error notices and the crash panel. The click opens a prefilled
// GitHub issue page in a new tab and copies the same details; it makes no request.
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
// as the shell does after its first paint
await (await import('@gladoffice/platform/error-report')).loadReportPage()

let component: ReturnType<typeof mount> | undefined
let clipboard: string[]
let opened: { url: string; target: string; features: string; copiedBefore: number }[]
beforeEach(() => {
  clipboard = []
  opened = []
  vi.spyOn(window, 'open').mockImplementation((url, target, features) => {
    opened.push({
      url: String(url),
      target: target ?? '',
      features: features ?? '',
      copiedBefore: clipboard.length,
    })
    return null
  })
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
  const tab = new Tab('t9', 'image', 'shelf.heic', undefined, false)
  tab.failure = 'This browser cannot open HEIC images. Open the image in Safari.'
  tab.failureLimit = true
  workspace.active = tab.id
  component = mount(EditorPanel, { target: document.body, props: { tab } })
  flushSync()
  const panel = within(document.body)
  expect(panel.getByRole('heading').textContent).toBe(
    'browserCannotOpenTitle {"name":"shelf.heic"}',
  )
  expect(panel.getByText(/Open the image in Safari/)).toBeTruthy()
  expect(panel.queryByRole('button', { name: 'tryAgain' })).toBeNull()
  expect(panel.queryByRole('button', { name: 'copyErrorDetails' })).toBeNull()
  expect(panel.queryByRole('link', { name: 'githubIssues' })).toBeNull()
})

it("a refusal about the user's own input or a missing connection offers Try again, no report", () => {
  const tab = new Tab('t10', 'sheets', 'Budget.xlsx', undefined, false)
  tab.failure = 'The document was not opened: it needs its password.'
  tab.failureInput = true
  workspace.active = tab.id
  component = mount(EditorPanel, { target: document.body, props: { tab } })
  flushSync()
  const panel = within(document.body)
  expect(document.querySelectorAll('.editor-error p')).toHaveLength(1)
  expect(panel.getByRole('button', { name: 'tryAgain' })).toBeTruthy()
  expect(panel.queryByRole('button', { name: 'copyErrorDetails' })).toBeNull()
  expect(panel.queryByRole('link', { name: 'githubIssues' })).toBeNull()
})

it("an editor whose code failed to load shows the connection text and copies the browser's error", async () => {
  const tab = new Tab('t8', 'image', 'photo.jpg', undefined, false)
  tab.failure = true
  tab.failureMessage = 'Importing a module script failed.'
  workspace.active = tab.id
  component = mount(EditorPanel, { target: document.body, props: { tab } })
  flushSync()
  const panel = within(document.body)
  expect(panel.getByText('editorLoadFailed')).toBeTruthy()
  expect(panel.queryByText(/Importing a module script failed/)).toBeNull()
  await fireEvent.click(panel.getByRole('button', { name: 'copyErrorDetails' }))
  await vi.waitFor(() => expect(clipboard).toHaveLength(1))
  expect(clipboard[0]).toContain('Error: Importing a module script failed.')
  expect(clipboard[0]).toContain('Editor: image')
})

it("the failure panel opens the issue page and copies a report with the editor's stack", async () => {
  const tab = new Tab('t1', 'sheets', 'Q3 forecast.xlsx', undefined, false)
  tab.failure = 'The workbook Q3 forecast could not be read.'
  tab.failureStack = 'Error: The workbook could not be read.\n    at open (sheets.js:4:2)'
  workspace.active = tab.id
  // the shell's known names: its tabs' (main.ts)
  const { startErrorReports } = await import('../../src/lib/bug-report')
  startErrorReports(
    () => undefined,
    () => [tab.title],
  )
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
  // the new tab opens in the click, before the copy awaits anything
  expect(opened).toHaveLength(1)
  expect(opened[0]).toMatchObject({ target: '_blank', features: 'noopener,noreferrer' })
  expect(opened[0]!.copiedBefore).toBe(0)
  const issue = new URL(opened[0]!.url)
  expect(`${issue.origin}${issue.pathname}`).toBe(
    'https://github.com/gladoffice/gladoffice/issues/new',
  )
  expect(issue.searchParams.get('title')).toBe('[sheets] The workbook <file> could not be read.')
  expect(issue.searchParams.get('body')).toContain('at open (sheets.js:4:2)')
  expect(opened[0]!.url).not.toContain('Q3')
  await vi.waitFor(() => expect(clipboard).toHaveLength(1))
  const report = clipboard[0]!
  expect(report).toContain('Editor: sheets')
  expect(report).toContain('Language: de')
  expect(report).toContain(`Browser: ${navigator.userAgent}`)
  expect(report).toContain('Error: The workbook <file> could not be read.')
  expect(report).not.toContain('Q3')
  expect(report).toContain('at open (sheets.js:4:2)')
  // the shell confirms the copy and links to the same issue page
  await vi.waitFor(() => expect(notices.at(-1)?.actions).toHaveLength(1))
  const confirmation = notices.at(-1)!
  expect(typeof confirmation.message === 'function' && confirmation.message()).toContain(
    'errorDetailsCopied',
  )
  expect(confirmation.actions[0]).toMatchObject({ href: opened[0]!.url })
})

it('an error notice offers Report on GitHub; a status notice does not', async () => {
  component = mount(Notices, { target: document.body })
  notify('Saved', false)
  notify(() => 'Could not save “Plan.docx”: disk full', true)
  flushSync()
  const [status, error] = document.querySelectorAll<HTMLElement>('.notice')
  expect(within(status!).queryByRole('button', { name: 'copyErrorDetails' })).toBeNull()
  await fireEvent.click(within(error!).getByRole('button', { name: 'copyErrorDetails' }))
  expect(opened).toHaveLength(1)
  await vi.waitFor(() => expect(clipboard).toHaveLength(1))
  expect(clipboard[0]).toContain('Error: Could not save “<file>”: disk full')
  expect(clipboard[0]).toContain('Editor: shell')
})

it("an error notice about the user's own input offers no report", async () => {
  component = mount(Notices, { target: document.body })
  const { PlatformError } = await import('@gladoffice/platform')
  const named = new PlatformError('Choose a file name ending in .webm.', 'wrong-extension', 'x')
  notify(() => 'Could not save: choose a file name ending in .webm.', named)
  notify(() => 'Could not save: disk full', new Error('disk full'))
  flushSync()
  const [input, unexpected] = document.querySelectorAll<HTMLElement>('.notice')
  expect(input!.getAttribute('role')).toBe('alert')
  expect(within(input!).queryByRole('button', { name: 'copyErrorDetails' })).toBeNull()
  expect(within(unexpected!).getByRole('button', { name: 'copyErrorDetails' })).toBeTruthy()
})

it('the report notice links to the prefilled issue page in a new tab', async () => {
  component = mount(Notices, { target: document.body })
  const { errorDetailsCopied } = await import('../../src/lib/bug-report')
  const url = 'https://github.com/gladoffice/gladoffice/issues/new?title=x&body=y'
  errorDetailsCopied(true, url)
  flushSync()
  const link = within(document.body).getByRole('link', { name: 'openIssues' }) as HTMLAnchorElement
  expect(link.getAttribute('href')).toBe(url)
  expect(link.target).toBe('_blank')
  expect([...link.relList]).toEqual(['noopener', 'noreferrer'])
  expect(within(document.body).queryByRole('button', { name: 'openIssues' })).toBeNull()
  // following it leaves the notice
  link.addEventListener('click', (event) => event.preventDefault())
  await fireEvent.click(link)
  expect(notices).toHaveLength(0)
  // an address from elsewhere falls back to the issue list
  errorDetailsCopied(true, 'https://example.com/')
  expect(notices.at(-1)!.actions[0]).toMatchObject({
    href: 'https://github.com/gladoffice/gladoffice/issues',
  })
})

it('says so when the clipboard refuses, still naming where to send it', async () => {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async () => Promise.reject(new Error('denied')) },
  })
  Object.defineProperty(document, 'execCommand', { configurable: true, value: () => false })
  const { reportError } = await import('../../src/lib/bug-report')
  expect(await reportError({ message: 'x' })).toBe(false)
  expect(opened).toHaveLength(1)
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
  expect(opened).toHaveLength(1)
  broken.on = false
  await fireEvent.click(view.getByRole('button', { name: 'tryAgain' }))
  flushSync()
  expect(view.queryByRole('alert')).toBeNull()
  expect(document.body.textContent).toContain('Home works')
})
