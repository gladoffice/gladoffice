// SPDX-License-Identifier: Apache-2.0
// The deck theme (docs/spec/editors.md, Themes; parity row 104).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { applyTheme, createDocument, createText, THEMES } from '@gladoffice/artboard/model'
import { exportPptx, importPptx, savePptxOnto, type PptxBase } from '../src/index'

const repo = resolve(import.meta.dirname, '../../..')
const business = () =>
  new Uint8Array(
    readFileSync(resolve(repo, 'packages/pptx-engine/tests/fixtures/01_standard_business.pptx')),
  )
const same = (a?: Uint8Array, b?: Uint8Array) =>
  !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i])

describe('deck theme', () => {
  it('the deck theme round-trips through PowerPoint', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Theme' })
    doc.pages[0]!.elements.push(createText({ text: 'Hi' }))
    const ocean = THEMES.find((t) => t.name === 'Ocean')!
    doc.theme = structuredClone(ocean)
    const back = (await importPptx((await exportPptx(doc)).bytes)).doc
    expect(back.theme).toEqual(ocean)
  })

  it('saving keeps the theme part unless the theme changed', async () => {
    const original = business()
    const { doc, source } = await importPptx(original)
    expect(doc.theme?.colors.accent1).toMatch(/^#[0-9a-f]{6}$/)
    const base: PptxBase = { bytes: original, source, snapshot: structuredClone(doc) }
    const theme = 'ppt/theme/theme1.xml'
    const kept = await savePptxOnto(doc, base)
    expect(same(unzipSync(kept.bytes)[theme], unzipSync(original)[theme])).toBe(true)
    const earth = THEMES.find((t) => t.name === 'Earth')!
    applyTheme(doc, earth)
    const saved = await savePptxOnto(doc, base)
    const back = (await importPptx(saved.bytes)).doc
    expect(back.theme).toMatchObject({ colors: earth.colors, fonts: earth.fonts })
  })

  it('a colour scheme name with an ampersand keeps its spelling through saves', async () => {
    const zip = unzipSync(business())
    const part = 'ppt/theme/theme1.xml'
    zip[part] = strToU8(
      strFromU8(zip[part]!).replace(
        /<a:clrScheme name="[^"]*"/,
        '<a:clrScheme name="Blue &amp; Gold"',
      ),
    )
    const bytes = zipSync(zip)
    const { doc, source } = await importPptx(bytes)
    expect(doc.theme?.name).toBe('Blue & Gold')
    const base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
    doc.theme = { ...doc.theme!, colors: { ...doc.theme!.colors, accent1: '#123456' } }
    const saved = await savePptxOnto(doc, base)
    expect(strFromU8(unzipSync(saved.bytes)[part]!)).toContain(
      '<a:clrScheme name="Blue &amp; Gold"',
    )
    expect((await importPptx(saved.bytes)).doc.theme?.name).toBe('Blue & Gold')
  })
})
