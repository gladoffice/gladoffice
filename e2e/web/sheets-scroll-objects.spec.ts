// SPDX-License-Identifier: Apache-2.0
// Charts and pictures while the sheet scrolls (docs/spec/editors/spreadsheet.md, Objects while
// scrolling): what stays in view keeps its node, and no frame shows it empty or unmeasured.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import JSZip from 'jszip'
import { fallbackFileApis } from './helpers'
import { openSheet } from './sheets-helpers'
import { api } from './sheets-nightly-helpers'

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const DRAW = 'http://schemas.openxmlformats.org/drawingml/2006'
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
const ROWS = 400

/** 400 rows; charts under each other in columns B to H, pictures in J to L, all from row 3 on. */
async function objectsWorkbook(charts: number, pictures: number): Promise<Buffer> {
  const zip = new JSZip()
  const rels = (...targets: [id: string, type: string, target: string][]) =>
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${targets
      .map(([id, type, to]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${to}"/>`)
      .join('')}</Relationships>`
  const part = (name: string, type: string) =>
    `<Override PartName="/xl/${name}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`
  const numbers = Array.from({ length: charts }, (_, n) => n + 1)
  zip.file(
    '[Content_Types].xml',
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="xml" ContentType="application/xml"/>${part('workbook.xml', 'spreadsheetml.sheet.main')}${part('worksheets/sheet1.xml', 'spreadsheetml.worksheet')}${part('worksheets/sheet2.xml', 'spreadsheetml.worksheet')}${part('drawings/drawing1.xml', 'drawing')}${numbers.map((n) => part(`charts/chart${n}.xml`, 'drawingml.chart')).join('')}</Types>`,
  )
  zip.file('_rels/.rels', rels(['rId1', 'officeDocument', 'xl/workbook.xml']))
  zip.file(
    'xl/workbook.xml',
    `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/><sheet name="Other" sheetId="2" r:id="rId2"/></sheets></workbook>`,
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    rels(
      ['rId1', 'worksheet', 'worksheets/sheet1.xml'],
      ['rId2', 'worksheet', 'worksheets/sheet2.xml'],
    ),
  )
  const rows = Array.from(
    { length: ROWS },
    (_, r) => `<row r="${r + 1}"><c r="A${r + 1}"><v>${(r % 9) + 1}</v></c></row>`,
  )
  zip.file(
    'xl/worksheets/sheet1.xml',
    `<worksheet xmlns="${MAIN}" xmlns:r="${REL}"><sheetData>${rows.join('')}</sheetData><drawing r:id="rId1"/></worksheet>`,
  )
  zip.file('xl/worksheets/sheet2.xml', `<worksheet xmlns="${MAIN}"><sheetData/></worksheet>`)
  zip.file(
    'xl/worksheets/_rels/sheet1.xml.rels',
    rels(['rId1', 'drawing', '../drawings/drawing1.xml']),
  )
  const anchor = (column: number, row: number, wide: number, high: number, object: string) =>
    `<xdr:twoCellAnchor><xdr:from><xdr:col>${column}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>${column + wide}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row + high}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>${object}<xdr:clientData/></xdr:twoCellAnchor>`
  const chart = (n: number) =>
    `<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${n + 1}" name="Chart ${n}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="${DRAW}/chart"><c:chart xmlns:c="${DRAW}/chart" r:id="rId${n}"/></a:graphicData></a:graphic></xdr:graphicFrame>`
  const picture = (id: number) =>
    `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${id}" name="Picture ${id}"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId${charts + 1}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic>`
  zip.file(
    'xl/drawings/drawing1.xml',
    `<xdr:wsDr xmlns:xdr="${DRAW}/spreadsheetDrawing" xmlns:a="${DRAW}/main" xmlns:r="${REL}">${numbers
      .map((n) => anchor(1, 2 + (n - 1) * 16, 7, 14, chart(n)))
      .join('')}${Array.from({ length: pictures }, (_, n) =>
      anchor(9 + (n % 3), 2 + ((Math.floor(n / 3) * 5) % (ROWS - 10)), 1, 4, picture(1000 + n)),
    ).join('')}</xdr:wsDr>`,
  )
  zip.file(
    'xl/drawings/_rels/drawing1.xml.rels',
    rels(
      ...numbers.map(
        (n) => [`rId${n}`, 'chart', `../charts/chart${n}.xml`] as [string, string, string],
      ),
      [`rId${charts + 1}`, 'image', '../media/image1.png'],
    ),
  )
  zip.file('xl/media/image1.png', Buffer.from(PNG, 'base64'))
  const cache = (kind: 'str' | 'num', values: (string | number)[]) =>
    `<c:${kind}Lit><c:ptCount val="${values.length}"/>${values.map((v, i) => `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`).join('')}</c:${kind}Lit>`
  for (const n of numbers)
    zip.file(
      `xl/charts/chart${n}.xml`,
      `<c:chartSpace xmlns:c="${DRAW}/chart" xmlns:a="${DRAW}/main"><c:chart><c:plotArea><c:layout/><c:barChart><c:barDir val="bar"/><c:grouping val="clustered"/><c:ser><c:idx val="0"/><c:order val="0"/><c:cat>${cache('str', ['First group', 'Second group'])}</c:cat><c:val>${cache('num', [5, 7])}</c:val></c:ser><c:axId val="1"/><c:axId val="2"/></c:barChart><c:catAx><c:axId val="1"/><c:scaling/><c:axPos val="l"/><c:crossAx val="2"/></c:catAx><c:valAx><c:axId val="2"/><c:scaling/><c:axPos val="b"/><c:crossAx val="1"/></c:valAx></c:plotArea></c:chart></c:chartSpace>`,
    )
  return zip.generateAsync({ type: 'nodebuffer' })
}

type Watch = { replaced: number; empty: number; unmeasured: number }

/** Looks at every frame: which objects were taken out, are missing, or have text not measured. */
const watch = (frame: FrameLocator) =>
  frame.locator('body').evaluate((body) => {
    const objects = () => [...body.querySelectorAll('[data-print-visual]')]
    const first = objects()
    const seen: Watch = { replaced: 0, empty: 0, unmeasured: 0 }
    Object.assign(window, { objectsSeen: seen })
    new MutationObserver((records) => {
      for (const { removedNodes } of records)
        for (const node of removedNodes)
          if (node instanceof Element)
            seen.replaced +=
              Number(node.matches('[data-print-visual]')) +
              node.querySelectorAll('[data-print-visual]').length
    }).observe(body, { childList: true, subtree: true })
    const look = () => {
      const now = objects()
      const charts = [...body.querySelectorAll<SVGElement>('svg.chart-svg')]
      seen.empty += Number(
        now.length < first.length || now.some((one) => !one.querySelector('svg, img')),
      )
      seen.unmeasured += Number(
        charts.some((one) => one.style.getPropertyValue('--chart-pt') === '1px'),
      )
      requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  })
const seen = (frame: FrameLocator) =>
  frame.locator('body').evaluate(() => {
    const { objectsSeen } = window as unknown as { objectsSeen: Watch }
    return { ...objectsSeen }
  })

async function open(page: Page, path: string, charts: number, pictures: number) {
  await writeFile(path, await objectsWorkbook(charts, pictures))
  await fallbackFileApis(page)
  await page.goto('/')
  const frame = await openSheet(page, path)
  await expect(frame.locator('.status-msg')).toContainText(/Workbook fully loaded|rows available/)
  await expect(frame.locator('[data-print-visual]')).toHaveCount(charts + pictures)
  await expect(frame.locator('[data-print-visual] img')).toHaveCount(pictures)
  return frame
}

/** The objects' boxes on screen, those out of view as they are. */
const boxes = (frame: FrameLocator) =>
  frame.locator('[data-print-visual]').evaluateAll((all) =>
    all
      .map((one) => {
        const { x, y, width, height } = one.firstElementChild!.getBoundingClientRect()
        return [one.getAttribute('data-print-visual'), ...[x, y, width, height].map(Math.round)]
      })
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
  )

/** Turns the wheel over the grid, a step at a time. */
async function wheel(page: Page, frame: FrameLocator, steps: number[]) {
  const box = (await frame.locator('#univer-container').boundingBox())!
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2)
  for (const step of steps) {
    const before = JSON.stringify(await boxes(frame))
    await page.mouse.wheel(0, step)
    await expect.poll(async () => JSON.stringify(await boxes(frame))).not.toBe(before)
    // time for an install, which comes 100 ms after the scroll, to do what it must not
    await page.waitForTimeout(300)
  }
}

test('charts and pictures keep their nodes while the sheet scrolls', async ({ page }, testInfo) => {
  const frame = await open(page, testInfo.outputPath('objects.xlsx'), 5, 20)
  const chart = frame.locator('.xlsx-chart').first()
  const top = async () => (await chart.boundingBox())!.y
  const before = await top()
  await watch(frame)
  await wheel(page, frame, [100, 100, 100])
  expect(await top()).toBeLessThan(before - 100)
  await wheel(page, frame, [-100, 100, -100, -100, -100])
  expect(await top()).toBeCloseTo(before, 0)
  expect(await seen(frame)).toMatchObject({ replaced: 0, empty: 0, unmeasured: 0 })
})

test('an object left in place by a scroll lies where a new one would', async ({
  page,
}, testInfo) => {
  const frame = await open(page, testInfo.outputPath('objects.xlsx'), 5, 20)
  const show = (name: string) =>
    api(frame, `const b = api.getActiveWorkbook(); b.setActiveSheet(b.getSheetByName('${name}'))`)
  for (const change of [
    'setRowHeight(0, 70)',
    'setColumnWidth(0, 120)',
    'hideRows(20, 3)',
    'zoom(1.5)',
    'setFrozenRows(2)',
    'getRange("A1:A400").createFilter().setColumnFilterCriteria(0, { colId: 0, filters: { filters: ["1", "2", "3", "4", "5"] } })',
  ]) {
    await api(frame, `void api.getActiveWorkbook().getActiveSheet().${change}`)
    await wheel(page, frame, [100, 100, -100])
    const kept = await boxes(frame)
    await show('Other')
    await expect(frame.locator('[data-print-visual]')).toHaveCount(0)
    await show('Data')
    await expect.poll(() => boxes(frame), { message: change }).toEqual(kept)
  }
  // there and back before an install can run: Univer took the objects out on the way
  const objects = frame.locator('[data-print-visual]')
  const count = await objects.count()
  await api(
    frame,
    `const b = api.getActiveWorkbook(); for (const n of ['Other', 'Data']) b.setActiveSheet(b.getSheetByName(n))`,
  )
  await expect(objects).toHaveCount(count)
})
