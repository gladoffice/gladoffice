// SPDX-License-Identifier: Apache-2.0
// docs/spec/sheets-agent.md, Icon sets and thresholds: an icon set with thresholds from a
// mocked AI run is a live rule in the grid and is saved as the file's iconSet. The provider
// is mocked: no request leaves the machine.
import { expect, test, type FrameLocator } from '@playwright/test'
import JSZip from 'jszip'
import { editor, fallbackFileApis, saveDownload } from './helpers'
import { configureProvider, mockMessages, textReply, toolReply } from './agent-helpers'

test.use({ serviceWorkers: 'block', actionTimeout: 30_000 })

type Debug = Window & {
  __gladofficeDebug?: {
    univerAPI?: {
      getActiveWorkbook(): {
        getActiveSheet(): {
          getSheetId(): string
          getRange(a1: string): { setValue(value: unknown): void }
          getConditionalFormattingRules(): { rule: { type: string } }[]
        }
      }
    }
  }
}

const activeSheet = (frame: FrameLocator) =>
  frame.locator('body').evaluate(() => {
    const sheet = (window as Debug)
      .__gladofficeDebug!.univerAPI!.getActiveWorkbook()
      .getActiveSheet()
    for (const [at, value] of [
      ['A1', 1],
      ['A2', 5],
      ['A3', 9],
    ] as const)
      sheet.getRange(at).setValue(value)
    return sheet.getSheetId()
  })

const ruleTypes = (frame: FrameLocator) =>
  frame.locator('body').evaluate(() =>
    (window as Debug)
      .__gladofficeDebug!.univerAPI!.getActiveWorkbook()
      .getActiveSheet()
      .getConditionalFormattingRules()
      .map((entry) => entry.rule.type),
  )

test('an icon set from the dock shows in the rules panel and survives Save As', async ({
  page,
}, testInfo) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await configureProvider(page)
  await page.getByRole('link', { name: 'New Sheet', exact: true }).click()
  const frame = await editor(page, 'sheets')
  await expect(frame.locator('#univer-container canvas').first()).toBeVisible()
  const sheetId = await activeSheet(frame)
  await mockMessages(page, [
    toolReply('propose_operations', {
      summary: 'Traffic lights',
      operations: [
        {
          op: 'add_conditional_format',
          sheetId,
          range: 'A1:A3',
          rule: {
            kind: 'iconSet',
            icons: '3TrafficLights1',
            thresholds: [
              { type: 'num', value: 3 },
              { type: 'num', value: 7, gte: false },
            ],
          },
        },
        {
          op: 'add_conditional_format',
          sheetId,
          range: 'A1:A3',
          rule: {
            kind: 'dataBar',
            min: { type: 'num', value: 0 },
            max: { type: 'num', value: 10 },
          },
        },
      ],
    }),
    textReply('Done.'),
  ])
  await page.locator('#agent-dock-button').click()
  const composer = page.locator('#agent-dock').getByRole('textbox', { name: 'Your message' })
  await composer.fill('Mark the values with traffic lights.')
  await composer.press('Enter')
  await expect(
    page.locator('#agent-dock').getByRole('log', { name: 'Conversation' }),
  ).toContainText('Done.')
  // The spec promises both rules, not their priority: Univer lists the newest rule first,
  // as Excel gives a new rule top priority, so compare the set of rule types.
  await expect
    .poll(async () => (await ruleTypes(frame)).sort())
    .toEqual(['dataBar', 'iconSet'])

  const saved = await saveDownload(page, testInfo, 'cf-icons.xlsx')
  const sheet = await (
    await JSZip.loadAsync(saved.bytes)
  )
    .file('xl/worksheets/sheet1.xml')!
    .async('string')
  expect(sheet).toContain(
    '<iconSet iconSet="3TrafficLights1"><cfvo type="percent" val="0"/><cfvo type="num" val="3"/>' +
      '<cfvo type="num" val="7" gte="0"/></iconSet>',
  )
  expect(sheet).toContain('<dataBar><cfvo type="num" val="0"/><cfvo type="num" val="10"/>')
})
