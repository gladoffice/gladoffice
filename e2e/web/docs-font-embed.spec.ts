// SPDX-License-Identifier: Apache-2.0
// Docs' Save As with embedded fonts and How much of each font (docs/spec/font-embedding.md,
// sections 1 to 3): a docx with a Latin line in Outfit and a Chinese line in Noto Sans SC
// saves with Whole font, Used slices and Used characters, and the file says which.
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { readDocxFontEmbedding } from '@gladoffice/docs-core/font-embed/docx'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis, fileMenuItem } from './helpers'

test.setTimeout(240_000)

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const LATIN = 'GladOffice'
const CHINESE = '你好，世界。文档字体嵌入'

const run = (font: string, text: string) =>
  `<w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:eastAsia="${font}"/></w:rPr><w:t>${text}</w:t></w:r>`

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('a docx saves with each font scope', async ({ page }, testInfo) => {
  const docx = await buildDocx({
    bodyXml: `<w:p>${run('Outfit', LATIN)}</w:p><w:p>${run('Noto Sans SC', CHINESE)}</w:p>`,
  })
  await dropFile(page, 'Scope.docx', Buffer.from(docx), DOCX)
  const frame = await editor(page, 'docs')
  await expect(frame.locator('.editor-scroll .tiptap').first()).toContainText(LATIN)

  const sizes: Record<string, number[]> = {}
  for (const [label, scope] of [
    ['Used characters', 'characters'],
    ['Used slices', 'slices'],
    ['Whole font', 'font'],
  ] as const) {
    const next = page.waitForEvent('download', { timeout: 200_000 })
    await fileMenuItem(page, /^Save As…/)
    const chooser = page.locator('#save-format-dialog')
    const embed = chooser.getByRole('switch', { name: 'Embed fonts' })
    if (!(await embed.isChecked())) await embed.check()
    await expect(chooser.locator('[data-family="Outfit"]')).toHaveAttribute('data-status', 'hosted')
    const choice = chooser
      .getByRole('radiogroup', { name: 'How much of each font' })
      .getByRole('radio', { name: label })
    // a document's default is Used characters
    if (scope === 'characters') await expect(choice).toBeChecked()
    await choice.check()
    await chooser.getByRole('button', { name: 'Save', exact: true }).click()
    const download = await next
    const path = testInfo.outputPath(`Scope-${scope}.docx`)
    await download.saveAs(path)
    expect(await download.failure()).toBeNull()
    await expect(page.locator('.tab[aria-selected="true"]')).not.toHaveAttribute('title', /Saving…/)
    const bytes = new Uint8Array(await readFile(path))
    const parts = unzipSync(bytes)
    const settings = strFromU8(parts['word/settings.xml']!)
    expect(settings).toContain('<w:embedTrueTypeFonts/>')
    expect(settings.includes('<w:saveSubsetFonts/>'), scope).toBe(scope === 'characters')
    expect(settings.includes('GladOfficeFontScope'), scope).toBe(scope === 'slices')
    const read = readDocxFontEmbedding(bytes)
    expect(read.setting.scope).toBe(scope)
    expect(read.stored.map((face) => [face.family, face.style]).sort()).toEqual([
      ['Noto Sans SC', 'regular'],
      ['Outfit', 'regular'],
    ])
    sizes[scope] = ['Outfit', 'Noto Sans SC'].map(
      (family) => read.stored.find((face) => face.family === family)!.bytes.length,
    )
  }
  // each family: Whole font > Used slices > Used characters
  for (const i of [0, 1]) {
    expect(sizes.font![i]).toBeGreaterThan(sizes.slices![i]!)
    expect(sizes.slices![i]).toBeGreaterThan(sizes.characters![i]!)
  }
  testInfo.annotations.push({ type: 'sizes', description: JSON.stringify(sizes) })
})
