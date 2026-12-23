// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis } from './helpers'

async function openPasteSpecial(page: Page, focusDocument = false) {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({
    bodyXml: '<w:p><w:r><w:t>Original clipboard target</w:t></w:r></w:p>',
  })
  await dropFile(
    page,
    'Clipboard.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap')
  await expect(content).toHaveText('Original clipboard target')
  await frame.locator('body').evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 24
    canvas.height = 12
    canvas.getContext('2d')!.fillRect(0, 0, 24, 12)
    const bitmap = new Promise<Blob>((resolve) => canvas.toBlob((blob) => resolve(blob!)))
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        read: async () => [
          {
            types: ['text/html', 'text/plain', 'image/png'],
            getType: async (type: string) =>
              type === 'image/png'
                ? bitmap
                : new Blob(
                    [
                      type === 'text/html'
                        ? '<p><strong>Clipboard α字</strong></p>'
                        : 'Clipboard α字',
                    ],
                    { type },
                  ),
          },
        ],
      },
    })
  })
  if (focusDocument) await content.click()
  await frame.getByRole('button', { name: 'Select All', exact: true }).click()
  await expect
    .poll(() =>
      content.evaluate((element) => {
        // WebKit includes paragraph separators at the end of a DOM selection.
        return element.ownerDocument.getSelection()?.toString().replace(/\n+$/, '')
      }),
    )
    .toBe('Original clipboard target')
  await frame.getByTestId('ribbon-paste-menu').click()
  await frame.getByRole('menuitem', { name: 'Paste Special', exact: false }).click()
  const dialog = frame.getByRole('dialog', { name: 'Paste Special', exact: true })
  await expect(dialog.getByRole('radio')).toHaveCount(3)
  return { frame, content, dialog }
}

test('Docs Paste Special preserves HTML formatting and undo', async ({ page }) => {
  const { frame, content, dialog } = await openPasteSpecial(page)
  await expect(dialog.getByRole('radio').nth(0)).toBeChecked()
  await dialog.getByRole('button', { name: 'OK', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(content).toHaveText('Clipboard α字')
  await expect(content.locator('strong')).toHaveText('Clipboard α字')
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(content).toHaveText('Original clipboard target')
})

test('Docs Paste Special pastes unformatted Unicode text and undoes', async ({ page }) => {
  const { frame, content, dialog } = await openPasteSpecial(page)
  await dialog.getByText('Unformatted Unicode Text', { exact: true }).click()
  await expect(dialog.getByRole('radio').nth(1)).toBeChecked()
  await dialog.getByRole('button', { name: 'OK', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(content).toHaveText('Clipboard α字')
  await expect(content.locator('strong')).toHaveCount(0)
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(content).toHaveText('Original clipboard target')
})

test('Docs Paste Special inserts a picture and undoes', async ({ page }) => {
  const { frame, content, dialog } = await openPasteSpecial(page)
  await dialog.getByText('Image', { exact: true }).dblclick()
  await expect(dialog).toHaveCount(0)
  const picture = content.locator('img[src^="data:image/png"]')
  await expect(picture).toHaveCount(1)
  await expect
    .poll(() =>
      picture.evaluate((image: HTMLImageElement) => [image.naturalWidth, image.naturalHeight]),
    )
    .toEqual([24, 12])
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(content).toHaveText('Original clipboard target')
  await expect(content.locator('img')).toHaveCount(0)
})

test('Docs Paste Special traps keyboard focus and cancels without editing', async ({ page }) => {
  const { frame, content, dialog } = await openPasteSpecial(page)
  await expect(dialog).toHaveAttribute('aria-modal', 'true')
  await dialog.getByRole('button', { name: 'OK', exact: true }).focus()
  // Tab wraps to the frame's Close, its first stop (docs/spec/shell.md, UI consistency)
  await page.keyboard.press('Tab')
  await expect(dialog.getByRole('button', { name: 'Close', exact: true })).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(dialog.getByRole('button', { name: 'OK', exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(frame.getByTestId('ribbon-paste-menu')).toBeFocused()
  await expect(content).toHaveText('Original clipboard target')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
})

test('Docs Clipboard buttons and shortcuts copy and cut the selection with Undo', async ({
  page,
}) => {
  const { frame, content, dialog } = await openPasteSpecial(page, true)
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await frame.locator('body').evaluate(() => {
    const records: { type: string; text: string; html: string }[] = []
    Object.assign(window, { clipboardRecords: records })
    for (const type of ['copy', 'cut'])
      document.addEventListener(type, (event) => {
        const data = (event as ClipboardEvent).clipboardData
        records.push({
          type,
          text: data?.getData('text/plain') ?? '',
          html: data?.getData('text/html') ?? '',
        })
      })
  })
  const records = () =>
    frame.locator('body').evaluate(
      () =>
        (
          window as unknown as {
            clipboardRecords: { type: string; text: string; html: string }[]
          }
        ).clipboardRecords,
    )
  await frame.getByRole('button', { name: 'Select All', exact: true }).click()
  await frame.getByRole('button', { name: /^Copy \(/ }).click()
  await expect.poll(records).toEqual([
    expect.objectContaining({
      type: 'copy',
      text: 'Original clipboard target',
      html: expect.stringContaining('Original clipboard target'),
    }),
  ])
  await expect(content).toHaveText('Original clipboard target')
  await frame.getByRole('button', { name: /^Cut \(/ }).click()
  await expect(content).toHaveText('')
  await expect.poll(async () => (await records()).map(({ type }) => type)).toEqual(['copy', 'cut'])
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(content).toHaveText('Original clipboard target')
  await frame.getByRole('button', { name: 'Select All', exact: true }).click()
  await page.keyboard.press('ControlOrMeta+c')
  await page.keyboard.press('ControlOrMeta+x')
  await expect(content).toHaveText('')
  await expect
    .poll(async () => (await records()).map(({ type }) => type))
    .toEqual(['copy', 'cut', 'copy', 'cut'])
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(content).toHaveText('Original clipboard target')
})

test('Docs paste options reapply the original clipboard and preserve undo', async ({ page }) => {
  const { frame, content, dialog } = await openPasteSpecial(page, true)
  await dialog.getByRole('button', { name: 'OK', exact: true }).click()
  await expect(content).toHaveText('Clipboard α字')
  await expect(content.locator('strong')).toHaveText('Clipboard α字')
  await frame.locator('body').evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        read: async () => {
          throw new Error('The captured paste must not reread the clipboard')
        },
      },
    })
  })
  const chip = frame.getByTestId('paste-options-chip')
  await chip.getByRole('button', { name: 'Paste Options' }).click()
  await chip.getByRole('menuitemradio', { name: 'Keep Text Only' }).click()
  await expect(content).toHaveText('Clipboard α字')
  await expect(content.locator('strong')).toHaveCount(0)
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(content).toHaveText('Clipboard α字')
  await expect(content.locator('strong')).toHaveText('Clipboard α字')
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(content).toHaveText('Original clipboard target')
  await frame.getByRole('button', { name: 'Redo', exact: true }).click()
  await expect(content.locator('strong')).toHaveText('Clipboard α字')
  await frame.getByRole('button', { name: 'Redo', exact: true }).click()
  await expect(content).toHaveText('Clipboard α字')
  await expect(content.locator('strong')).toHaveCount(0)
})

test('Docs paste options remember the default and dismiss with Escape', async ({ page }) => {
  const { frame, content, dialog } = await openPasteSpecial(page, true)
  await dialog.getByRole('button', { name: 'OK', exact: true }).click()
  const chip = frame.getByTestId('paste-options-chip')
  const trigger = chip.getByRole('button', { name: 'Paste Options' })
  await trigger.click()
  await chip.getByRole('menuitemradio', { name: 'Keep Text Only' }).click()
  await expect(content.locator('strong')).toHaveCount(0)
  await trigger.click()
  await chip.getByRole('checkbox').check()
  await expect(chip.getByRole('checkbox')).toBeChecked()
  await page.keyboard.press('Escape')
  await expect(chip.getByRole('menu')).toHaveCount(0)
  await expect(trigger).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(chip).toHaveCount(0)
  await expect(content).toBeFocused()
  await expect
    .poll(() =>
      frame
        .locator('body')
        .evaluate(() => localStorage.getItem('gladoffice.docs.pasteFromOtherApps')),
    )
    .toBe('text')
  await frame.getByRole('button', { name: 'Select All', exact: true }).click()
  await frame
    .getByRole('button', { name: 'Paste', exact: true })
    .and(frame.locator('button:not([aria-haspopup])'))
    .click()
  await expect(content).toHaveText('Clipboard α字')
  await expect(content.locator('strong')).toHaveCount(0)
  await chip.getByRole('button', { name: 'Paste Options' }).click()
  await expect(chip.getByRole('menuitemradio', { name: 'Keep Text Only' })).toHaveAttribute(
    'aria-checked',
    'true',
  )
})
