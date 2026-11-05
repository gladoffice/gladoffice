// SPDX-License-Identifier: Apache-2.0
// PDF-152 to PDF-155 (docs/spec/pdf-parity-plan.md, P15; docs/spec/pdf-ai-entry.md): the
// PDF AI entry points and document tools through the shell agent dock, against a
// mocked Anthropic endpoint. No request leaves the machine and no real key is used.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { ANNOT, readAnnotations } from '../../apps/pdf/src/engine/pdfium/annots'
import { extractDocumentText } from '../../apps/pdf/src/engine/pdfium/text'
import { closeActive, fallbackFileApis, saveDownload } from './helpers'
import { dragPdf, inspectPdf, openPdf, pageCoordinates } from './pdf-helpers'
import { configureProvider, mockMessages, textReply, toolReply } from './agent-helpers'

// Provider requests must reach the route mock instead of the service worker.
// The ribbon shows every group at this width; narrower, groups fold into menus.
test.use({ serviceWorkers: 'block', viewport: { width: 1920, height: 1080 } })

const dock = (page: Page) => page.locator('#agent-dock')
const composer = (page: Page) => dock(page).getByRole('textbox', { name: 'Your message' })
const transcript = (page: Page) => dock(page).getByRole('log', { name: 'Conversation' })
const changes = (page: Page) => dock(page).getByLabel('Changes', { exact: true })

const DOCUMENT_PRESETS = {
  'pdf.summarize': 'Summarize the captured selection, or the PDF',
  'pdf.key-points': 'List the key points in the captured selection',
  'pdf.review-summary': 'Summarize issues, questions and follow-ups',
  'pdf.process-notes': 'Read the PDF review notes within the current scope',
  'pdf.fill-form': 'Inspect the editable form fields',
} as const

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

/** Select the heading text of page one with the Select tool. */
async function selectHeading(page: Page, frame: FrameLocator) {
  await frame.getByTestId('tool-select').click()
  const at = await pageCoordinates(frame)
  await dragPdf(page, at, [72, 750], [255, 750])
  const selection = frame.getByTestId('pdf-ai-selection')
  await expect(selection).toBeVisible()
  return selection
}

test('PDF AI controls appear only with a provider, send presets only on click and hide again on Forget', async ({
  page,
}) => {
  const requests = await mockMessages(page, [
    textReply('Key points reply.'),
    textReply('Review reply.'),
    textReply('Process reply.'),
  ])
  const frame = await openPdf(page)
  await expect(frame.getByTestId('tab-home')).toBeVisible()
  await expect(frame.getByTestId('pdf-ai-ribbon')).toHaveCount(0)
  await expect(page.locator('#agent-dock-button')).toBeHidden()

  // Configuring a provider shows the PDF entry live, without reopening the file.
  await configureProvider(page)
  const ribbon = frame.getByTestId('pdf-ai-ribbon')
  await expect(ribbon).toBeVisible()
  await ribbon.locator('summary').click()
  for (const id of Object.keys(DOCUMENT_PRESETS))
    await expect(frame.getByTestId(`pdf-ai-preset-${id}`)).toBeVisible()
  // Fill form is disabled when the PDF has no form (docs/spec/pdf-agent.md, Presets).
  await expect(frame.getByTestId('pdf-ai-preset-pdf.fill-form')).toBeDisabled()
  // Selection presets need a captured selection.
  await expect(frame.getByTestId('pdf-ai-preset-pdf.explain')).toHaveCount(0)
  await ribbon.locator('summary').click()
  expect(requests).toHaveLength(0)

  let sent = 0
  for (const [id, prompt] of Object.entries(DOCUMENT_PRESETS)) {
    if (id === 'pdf.summarize') continue // agent-dock.spec.ts covers it.
    if (id === 'pdf.fill-form') continue // disabled: the sample has no form
    await ribbon.locator('summary').click()
    await frame.getByTestId(`pdf-ai-preset-${id}`).click()
    await expect(dock(page)).toBeVisible()
    await expect.poll(() => requests.length).toBe(++sent)
    expect(requests.at(-1)).toContain(prompt)
    // The request carries the PDF tools, not another editor's.
    expect(requests.at(-1)).toContain('"name":"pdf_read_pages"')
    await expect(dock(page).getByRole('button', { name: 'Send', exact: true })).toBeVisible()
  }
  await expect(transcript(page)).toContainText('Process reply.')

  // Forgetting the key hides the PDF entry live.
  await page.locator('#ai-button').click()
  await page.locator('#ai-panel').getByRole('button', { name: 'Forget key' }).click()
  await page.getByRole('button', { name: 'Close AI settings' }).click()
  await expect(frame.getByTestId('pdf-ai-ribbon')).toHaveCount(0)
  expect(requests).toHaveLength(sent)
})

test('PDF Ask AI on a text selection keeps the captured selection as scope after the composer takes focus', async ({
  page,
}) => {
  const requests = await mockMessages(page, [
    textReply('It is the first sample heading.'),
    textReply('Typed reply.'),
  ])
  await configureProvider(page)
  const frame = await openPdf(page)
  let selection = await selectHeading(page, frame)

  // A selection preset sends the selected text with its trusted prompt.
  await selection.locator('summary').click()
  await selection.getByTestId('pdf-ai-preset-pdf.explain').click()
  await expect(transcript(page)).toContainText('It is the first sample heading.')
  expect(requests).toHaveLength(1)
  expect(requests[0]).toContain('Explain only the captured selected text')
  expect(requests[0]).toContain('Sample page 1')
  expect(requests[0]).not.toContain('Sample page 2')
  // The run is scoped to the captured selection: no whole-document page reader among
  // its tools (the system prompt still names pdf_read_pages).
  expect(requests[0]).toContain('"name":"pdf_read_selection"')
  expect(requests[0]).not.toContain('"name":"pdf_read_pages"')

  // Ask AI moves focus to the composer; nothing is sent until the user sends.
  selection = await selectHeading(page, frame)
  await selection.getByRole('button', { name: 'Ask AI', exact: true }).click()
  await expect(composer(page)).toBeFocused()
  expect(requests).toHaveLength(1)
  await composer(page).fill('What does the selection say?')
  await composer(page).press('Enter')
  await expect(transcript(page)).toContainText('Typed reply.')
  expect(requests).toHaveLength(2)
  expect(requests[1]).toContain('What does the selection say?')
  expect(requests[1]).toContain('Sample page 1')
})

test('PDF agent tools add a note and reverse pages as undoable edits that save and reopen', async ({
  page,
}, info) => {
  const requests = await mockMessages(page, [
    toolReply('pdf_notes_add', {
      page: 1,
      rect: { left: 400, bottom: 700, right: 420, top: 720 },
      contents: 'Checked by the agent',
    }),
    toolReply('pdf_pages_reverse', {}),
    textReply('Added a note and reversed the pages.'),
  ])
  await configureProvider(page)
  await openPdf(page)
  await page.locator('#agent-dock-button').click()
  await expect(composer(page)).toBeFocused()
  await composer(page).fill('Note page one, then reverse the pages.')
  await composer(page).press('Enter')
  await expect(transcript(page)).toContainText('Added a note and reversed the pages.')
  expect(requests[0]).toContain('pdf_notes_add')
  expect(requests[0]).toContain('pdf_pages_reverse')
  await expect(changes(page).locator('.receipt')).toHaveCount(2)
  await expect(page.locator('.tab[aria-selected="true"]')).toHaveClass(/is-dirty/)

  const edited = await saveDownload(page, info, 'agent-edited.pdf')
  const result = await inspectPdf(edited.bytes, (doc) => ({
    text: extractDocumentText(doc),
    notes: [0, 1].map((index) =>
      readAnnotations(doc, index)
        .filter((annotation) => annotation.subtype === ANNOT.TEXT)
        .map((annotation) => annotation.contents),
    ),
  }))
  expect(result.text[0]).toContain('Sample page 2')
  expect(result.text[1]).toContain('Sample page 1')
  // The note stays with the page it was added to, now second.
  expect(result.notes).toEqual([[], ['Checked by the agent']])

  // Undo run reverts both tool changes, also after the save.
  await dock(page).getByRole('button', { name: 'Undo run' }).click()
  await expect(changes(page).getByText('Undone', { exact: true }).first()).toBeVisible()
  const undone = await saveDownload(page, info, 'agent-undone.pdf')
  const restored = await inspectPdf(undone.bytes, (doc) => ({
    text: extractDocumentText(doc),
    notes: readAnnotations(doc, 0).filter((annotation) => annotation.subtype === ANNOT.TEXT),
  }))
  expect(restored.text[0]).toContain('Sample page 1')
  expect(restored.text[1]).toContain('Sample page 2')
  expect(restored.notes).toEqual([])

  await closeActive(page)
  const reopened = await openPdf(page, edited.path)
  await expect(reopened.getByTestId('page-count')).toContainText('2')
  await reopened.getByTestId('thumb-1').click()
  await expect(reopened.locator('[data-testid^="annot-1-"][data-subtype="1"]')).toHaveCount(1)
})
