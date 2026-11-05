// SPDX-License-Identifier: Apache-2.0
// Undo run in the Docs dock after a formatting run (docs/spec/docs-shared-agent.md,
// External stores and history). The provider is mocked: no request leaves the machine.
import { writeFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { editor, fallbackFileApis, openFile } from './helpers'
import { configureProvider, mockMessages, textReply, toolReply } from './agent-helpers'

test.use({ serviceWorkers: 'block' })

const p = (text: string) => `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`
const bold = (text: string) =>
  `<w:p><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`
const dock = (page: Page) => page.locator('#agent-dock')

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

test('Undo run after a formatting run restores the document', async ({ page }, info) => {
  const path = info.outputPath('update.docx')
  writeFileSync(
    path,
    await buildDocx({
      bodyXml:
        bold('PROJECT UPDATE') +
        bold('1. Summary') +
        p('The team made progress and teh rate went up.') +
        bold('2. Key achievements') +
        p('- Launched onboarding') +
        p('- Reduced load time') +
        bold('Next steps') +
        p('1) Hire two engineers') +
        p('2) Agree budget'),
    }),
  )
  await mockMessages(page, [
    toolReply('read_blocks', { startBlockIndex: 0, endBlockIndex: 8 }),
    toolReply('guide', { topic: 'ops' }),
    toolReply('apply_ops', {
      ops: [
        { op: 'setHeadingLevel', target: { blockIndexes: [0] }, level: 1 },
        { op: 'setHeadingLevel', target: { blockIndexes: [1, 3, 6] }, level: 2 },
        { op: 'setFont', target: { blockIndexes: [1, 3, 6] }, bold: false },
        { op: 'findReplace', find: '- ', replace: '' },
        { op: 'setList', target: { blockIndexes: [4, 5] }, kind: 'bullet' },
        { op: 'setList', target: { blockIndexes: [7, 8] }, kind: 'number' },
        { op: 'setParagraphFormat', target: { blockIndexes: [2] }, spaceAfter: 120 },
      ],
    }),
    toolReply('render', {}),
    textReply('Formatting is tidied up.'),
  ])
  await page.goto('/')
  await configureProvider(page)
  await openFile(page, path)
  const frame = await editor(page, 'docs')
  const body = frame.locator('.tiptap').first()
  await expect(body).toContainText('Agree budget')
  const before = await body.innerHTML()
  await page.locator('#agent-dock-button').click()
  const composer = dock(page).getByRole('textbox', { name: 'Your message' })
  await composer.fill('Tidy up the formatting.')
  await composer.press('Enter')
  await expect(dock(page)).toContainText('Formatting is tidied up.')
  await expect.poll(() => body.innerHTML()).not.toBe(before)
  await dock(page).getByRole('button', { name: 'Undo run' }).click()
  await expect(dock(page).getByText('Undone', { exact: true }).first()).toBeVisible()
  await expect.poll(() => body.innerHTML()).toBe(before)
})
