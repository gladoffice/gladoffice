// SPDX-License-Identifier: Apache-2.0
// Docs' Save As with embedded fonts and How much of each font (docs/spec/font-embedding.md,
// sections 1 to 3): a docx with a Latin line in Outfit and a Chinese line in Noto Sans SC
// saves with Whole font, Used slices and Used characters, and the file says which; a docx
// that carries a font reopens and draws with it (Acceptance, docx).
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, test, type Locator } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { embedDocxFonts, readDocxFontEmbedding } from '@gladoffice/docs-core/font-embed/docx'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { closeActive, dropFile, editor, fallbackFileApis, fileMenuItem, repoRoot } from './helpers'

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

/** A family no machine and no font site has: only the file that carries it can draw it. */
const CARRIED = 'GladOffice Embedded Test'
const CARRIED_TEXT = 'Brought along'

/** `line` draws in `family`: its face is registered from the file and loaded, and the text's own style names it */
async function expectDrawnIn(line: Locator, family: string): Promise<void> {
  await expect
    .poll(() =>
      line.evaluate(async (el, family) => {
        await document.fonts.ready
        const registered = [...document.fonts].some(
          (face) => face.family.replace(/"/g, '') === family && face.status === 'loaded',
        )
        // the family resolves: text measured in it differs from the generic fallback after it
        const cx = document.createElement('canvas').getContext('2d')!
        const width = (stack: string) => {
          cx.font = `32px ${stack}`
          return cx.measureText('Brought along 0123').width
        }
        const resolves = width(`"${family}", monospace`) !== width('monospace')
        return registered && resolves && getComputedStyle(el).fontFamily.includes(family)
      }, family),
    )
    .toBe(true)
}

test('a docx saved with embedded fonts reopens and draws with them', async ({ page }, testInfo) => {
  // a Word file that carries a font under a made-up name (a repository font's bytes), and a
  // line in a hosted font the file does not carry yet
  const carlito = new Uint8Array(
    await readFile(resolve(repoRoot, 'packages/ui/src/fonts/Carlito-Regular.ttf')),
  )
  const source = await embedDocxFonts(
    await buildDocx({
      bodyXml: `<w:p>${run(CARRIED, CARRIED_TEXT)}</w:p><w:p>${run('Outfit', LATIN)}</w:p>`,
    }),
    [{ family: CARRIED, style: 'regular', bytes: carlito, stored: false }],
    { embed: true, scope: 'characters', families: null },
  )
  await dropFile(page, 'Carried.docx', Buffer.from(source), DOCX)
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap').first()
  await expect(content).toContainText(LATIN)
  // the first open draws with the carried face, registered from the file's bytes
  await expectDrawnIn(content.getByText(CARRIED_TEXT), CARRIED)

  // Save As: the file's own setting (on, the carried family ticked); tick the hosted one too
  const next = page.waitForEvent('download', { timeout: 200_000 })
  await fileMenuItem(page, /^Save As…/)
  const chooser = page.locator('#save-format-dialog')
  await expect(chooser.getByRole('switch', { name: 'Embed fonts' })).toBeChecked()
  const carried = chooser.locator(`[data-family="${CARRIED}"]`)
  await expect(carried).toHaveAttribute('data-status', 'stored')
  await expect(carried.getByRole('checkbox')).toBeChecked()
  const outfit = chooser.locator('[data-family="Outfit"]')
  await expect(outfit).toHaveAttribute('data-status', 'hosted')
  await outfit.getByRole('checkbox').check()
  await chooser.getByRole('button', { name: 'Save', exact: true }).click()
  const download = await next
  const path = testInfo.outputPath('Carried-saved.docx')
  await download.saveAs(path)
  expect(await download.failure()).toBeNull()
  await expect(page.locator('.tab[aria-selected="true"]')).not.toHaveAttribute('title', /Saving…/)
  const saved = new Uint8Array(await readFile(path))
  // both faces are in the file: the carried one as it was, the hosted one cut to its characters
  const read = readDocxFontEmbedding(saved)
  expect(read.setting).toMatchObject({ embed: true, scope: 'characters' })
  expect(read.stored.map((face) => [face.family, face.style]).sort()).toEqual([
    [CARRIED, 'regular'],
    ['Outfit', 'regular'],
  ])
  const kept = read.stored.find((face) => face.family === CARRIED)!
  expect(Buffer.from(kept.bytes).equals(Buffer.from(carlito))).toBe(true)

  // a fresh page has no such family; the saved file brings it back and draws with it
  await closeActive(page)
  await page.reload()
  expect(
    await page.evaluate(
      (family) => [...document.fonts].some((face) => face.family.replace(/"/g, '') === family),
      CARRIED,
    ),
  ).toBe(false)
  await dropFile(page, 'Carried saved.docx', Buffer.from(saved), DOCX)
  const reopened = (await editor(page, 'docs')).locator('.editor-scroll .tiptap').first()
  await expect(reopened).toContainText(LATIN)
  await expectDrawnIn(reopened.getByText(CARRIED_TEXT), CARRIED)

  // and the reopened file lists both families as its own (stored), embedding on
  await fileMenuItem(page, /^Save As…/)
  const again = page.locator('#save-format-dialog')
  await expect(again.getByRole('switch', { name: 'Embed fonts' })).toBeChecked()
  for (const family of [CARRIED, 'Outfit']) {
    const row = again.locator(`[data-family="${family}"]`)
    await expect(row).toHaveAttribute('data-status', 'stored')
    await expect(row.getByRole('checkbox')).toBeChecked()
  }
  await again.locator('[data-command="dialog.save-format.cancel"]').click()
  await expect(again).toBeHidden()
})
