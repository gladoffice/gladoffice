// SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { subEditorPicturesDocx } from '../../apps/docs/tests/helpers/sub-editor-pictures'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis } from './helpers'
import { caretKey } from './helpers/keyboard'

async function openTarget(page: Page) {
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
  return { frame, content }
}

async function openPasteSpecial(page: Page, focusDocument = false) {
  const { frame, content } = await openTarget(page)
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
  const always = chip.getByRole('menuitemcheckbox', { name: 'Always use this choice' })
  await always.check()
  await expect(always).toBeChecked()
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

test('Docs paste from Word keeps its pictures and cell borders', async ({ page }) => {
  const { frame, content, dialog } = await openPasteSpecial(page, true)
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await content.evaluate((element) => {
    const canvas = document.createElement('canvas')
    canvas.width = 24
    canvas.height = 12
    canvas.getContext('2d')!.fillRect(0, 0, 24, 12)
    const hex = [...atob(canvas.toDataURL('image/png').split(',')[1]!)]
      .map((c) => c.charCodeAt(0).toString(16).padStart(2, '0'))
      .join('')
    const picture = `{\\*\\shppict{\\pict\\picscalex200\\picscaley200\\picwgoal360\\pichgoal180\\pngblip\\bliptag7 ${hex}}}{\\nonshppict{\\pict\\wmetafile8 0100}}`
    const img = '<img width=48 height=24 src="file:///C:/Temp/msohtmlclip1/01/clip_image001.png">'
    const data = new DataTransfer()
    data.setData(
      'text/html',
      `<p class=MsoNormal>Word ${img} text</p><table class=MsoTableGrid><tr><td style="border:solid #C00000 1.0pt">${img}</td></tr></table>`,
    )
    data.setData('text/rtf', `{\\rtf1 Word ${picture} text ${picture}}`)
    data.setData('text/plain', 'Word text')
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true })
    // Firefox drops the data a script gives a paste event
    Object.defineProperty(event, 'clipboardData', { value: data })
    element.dispatchEvent(event)
  })
  const pictures = content.locator('img[src^="data:image/png"]')
  await expect(pictures).toHaveCount(2)
  // ProseMirror puts empty images of its own on both sides of a picture alone in its line
  await expect(content.locator('td img:not(.ProseMirror-separator)')).toHaveCount(1)
  await expect
    .poll(() =>
      pictures.evaluateAll((all) =>
        all.map((image) => [(image as HTMLImageElement).naturalWidth, image.clientWidth]),
      ),
    )
    .toEqual([
      [24, 48],
      [24, 48],
    ])
  await expect(content.locator('td')).toHaveCSS('border-top-color', 'rgb(192, 0, 0)')
  await expect(frame.getByText('Some images are missing', { exact: false })).toHaveCount(0)
})

test('Docs a header takes the picture of a paste from Word', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(
    page,
    'Header.docx',
    Buffer.from(await subEditorPicturesDocx()),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  const paste = (target: Locator, html: string, picture: boolean) =>
    target.evaluate(
      (element, [html, picture]) => {
        const canvas = document.createElement('canvas')
        canvas.width = 24
        canvas.height = 12
        canvas.getContext('2d')!.fillRect(0, 0, 24, 12)
        const hex = [...atob(canvas.toDataURL('image/png').split(',')[1]!)]
          .map((c) => c.charCodeAt(0).toString(16).padStart(2, '0'))
          .join('')
        const data = new DataTransfer()
        data.setData('text/html', html)
        if (picture)
          data.setData('text/rtf', `{\\rtf1 {\\pict\\picwgoal360\\pichgoal180\\pngblip ${hex}}}`)
        const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true })
        // Firefox drops the data a script gives a paste event
        Object.defineProperty(event, 'clipboardData', { value: data })
        element.dispatchEvent(event)
      },
      [html, picture] as const,
    )
  // a paste in the text waits for the code that reads pastes, which a header's does not
  const content = frame.locator('.editor-scroll .tiptap').first()
  await content.click()
  await paste(content, '<p>Pasted text</p>', false)
  await expect(content).toContainText('Pasted text')
  const header = frame.locator('.page-wrap .page-hf-header').first()
  await header.dblclick()
  const strip = header.locator('.page-hf-editor')
  await expect(strip.locator('img.doc-inline-img')).toHaveCount(1)
  await strip.press('End')
  await paste(
    strip,
    '<p class=MsoNormal><img width=24 height=12 src="file:///C:/Temp/clip_image001.png"></p>',
    true,
  )
  await expect(strip.locator('img.doc-inline-img[src^="data:image/png"]')).toHaveCount(2)
  await expect(frame.getByText('Some images are missing', { exact: false })).toHaveCount(0)
})

test.describe('before the code that reads pastes is in', () => {
  // the page's own requests, so that the code can be held back
  test.use({ serviceWorkers: 'block' })

  test('Docs paste at once, save at once: the file holds the paste', async ({ page }) => {
    let arrive!: () => void
    const held = new Promise<void>((resolve) => (arrive = resolve))
    await page.route(/\/docs-text[^/]*\.js/, async (route) => {
      await held
      await route.continue()
    })
    const { content } = await openTarget(page)
    await content.press(caretKey('End'))
    await content.evaluate((element) => {
      const data = new DataTransfer()
      data.setData('text/html', '<b>, then the paste</b>')
      data.setData('text/plain', ', then the paste')
      const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true })
      // Firefox drops the data a script gives a paste event
      Object.defineProperty(event, 'clipboardData', { value: data })
      element.dispatchEvent(event)
    })
    // unsaved while it waits
    await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
    await expect(content).toHaveText('Original clipboard target')
    const next = page.waitForEvent('download')
    await content.press('ControlOrMeta+s')
    arrive()
    const path = await (await next).path()
    const xml = strFromU8(unzipSync(await readFile(path))['word/document.xml']!)
    expect(xml.replace(/<[^>]+>/g, '')).toContain('Original clipboard target, then the paste')
    await expect(content.locator('strong')).toHaveText(', then the paste')
  })
})
