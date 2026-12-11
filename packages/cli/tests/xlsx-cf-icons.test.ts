// SPDX-License-Identifier: Apache-2.0
// docs/spec/sheets-agent.md, Icon sets and thresholds: `sheet apply` writes icon sets and
// color-scale and data-bar thresholds, and a later batch keeps them.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { run, tempDir } from './helpers'
import { book, part } from './xlsx-helpers'

async function apply(file: string, ops: unknown[]) {
  const path = join(tempDir(), 'ops.json')
  writeFileSync(path, JSON.stringify(ops))
  return run(['sheet', 'apply', file, '--ops', path, '--json'])
}

it('sheet apply writes icon sets and scale thresholds that survive a later batch', async () => {
  const file = await book(tempDir(), [['n'], [1], [5], [9]])
  const result = await apply(file, [
    {
      op: 'addConditionalFormat',
      sheet: 'table',
      range: 'A2:A4',
      rule: {
        kind: 'iconSet',
        icons: '3TrafficLights1',
        thresholds: [
          { type: 'num', value: 3 },
          { type: 'num', value: 7, gte: false },
        ],
        reverse: true,
      },
    },
    {
      op: 'addConditionalFormat',
      sheet: 'table',
      range: 'A2:A4',
      rule: {
        kind: 'colorScale',
        minColor: '#F8696B',
        midColor: '#FFEB84',
        maxColor: '#63BE7B',
        min: { type: 'num', value: 0 },
        mid: { type: 'percent', value: 40 },
        max: { type: 'num', value: 10 },
      },
    },
    {
      op: 'addConditionalFormat',
      sheet: 'table',
      range: 'A2:A4',
      rule: { kind: 'dataBar', min: { type: 'percentile', value: 10 }, max: { type: 'max' } },
    },
  ])
  expect(result.code, result.stdout).toBe(0)
  const expected = [
    '<iconSet iconSet="3TrafficLights1" reverse="1"><cfvo type="percent" val="0"/>' +
      '<cfvo type="num" val="3"/><cfvo type="num" val="7" gte="0"/></iconSet>',
    '<colorScale><cfvo type="num" val="0"/><cfvo type="percent" val="40"/><cfvo type="num" val="10"/>',
    '<dataBar><cfvo type="percentile" val="10"/><cfvo type="max"/>',
  ]
  for (const xml of expected) expect(await part(file, 'xl/worksheets/sheet1.xml')).toContain(xml)

  expect(
    (await apply(file, [{ op: 'setCell', sheet: 'table', address: 'B1', value: 'x' }])).code,
  ).toBe(0)
  const after = await part(file, 'xl/worksheets/sheet1.xml')
  for (const xml of expected) expect(after).toContain(xml)

  const read = await run(['sheet', 'read', file, '--json'])
  const features = read.json().detail.features ?? read.json().detail.sheets?.[0]?.features
  expect(features.conditionalFormats).toHaveLength(3)
})

it('sheet apply refuses an icon set with the wrong number of thresholds', async () => {
  const file = await book(tempDir(), [['n'], [1]])
  const result = await apply(file, [
    {
      op: 'addConditionalFormat',
      sheet: 'table',
      range: 'A2:A2',
      rule: { kind: 'iconSet', icons: '4Arrows', thresholds: [{ type: 'num', value: 1 }] },
    },
  ])
  expect(result.code).not.toBe(0)
  expect(result.stdout + result.stderr).toMatch(/4Arrows needs 3 thresholds/)
})
