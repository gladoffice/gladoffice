// SPDX-License-Identifier: Apache-2.0
// An SVG library asset inserted natively (docs/spec/svg-asset-library.md, 11) goes to
// PowerPoint as freeforms, one per shape in draw order (groups are flattened on export:
// docs/spec/pptx-mapping.md, Groups), never as a picture.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { expect, it } from 'vitest'
import { createDocument } from '@gladoffice/artboard/model'
import { assetElements } from '@gladoffice/artboard/media/svg-asset-native'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx } from '../src/index'

const repo = resolve(import.meta.dirname, '../../..')
const SHAPE = /<(?:path|circle|ellipse|rect|line|polygon|polyline)\s/g

it('an inserted asset exports as freeforms in draw order', async () => {
  const walker = readFileSync(
    resolve(repo, 'tools/svg-assets/tests/fixtures/people-walker-jacket-flat-cut.svg'),
    'utf8',
  )
  const crate = readFileSync(
    resolve(repo, 'packages/artboard/src/media/fixtures/objects-crate-shaded-game.svg'),
    'utf8',
  )
  const doc = createDocument({ width: 1920, height: 1080 })
  const box = assetElements(crate, { width: 800 }).group
  box.x += 900
  doc.pages[0]!.elements.push(assetElements(walker, { width: 800 }).group, box)
  const { bytes } = await exportPptx(doc)
  if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
  const xml = strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']!)
  const shapes = xml.match(/<p:sp>[\s\S]*?<\/p:sp>/g)!
  expect(shapes.filter((sp) => sp.includes('<a:custGeom>'))).toHaveLength(
    walker.match(SHAPE)!.length + crate.match(SHAPE)!.length,
  )
  expect(xml).not.toMatch(/<p:pic>/)
  // the far thigh first, as in the file; the swatch colours, a gradient and an alpha
  expect(shapes[0]).toContain('<a:srgbClr val="72849A"/>')
  expect(xml).toContain('<a:srgbClr val="E9A77F"/>')
  expect(xml).toMatch(/<a:gradFill[\s\S]*?A0522D/)
  expect(xml).toMatch(/<a:srgbClr val="E47869"><a:alpha val="\d+"\/>/)
})
