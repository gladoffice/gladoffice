// SPDX-License-Identifier: Apache-2.0
// `gladoffice guide style` (docs/spec/agent-editors.md, Visual styles and the AI): the
// brief block the in-app AI gets, for a design's style.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { STYLE_ITEMS, type StyleItem } from '../../artboard/src/types'
import { briefPath } from '../../../apps/web/src/stylepick-brief'
import { blankDesign, serializeDesign } from '../src/formats/design'
import { run, tempDir } from './helpers'

function setup() {
  const dir = tempDir()
  const data = join(dir, 'stylepick')
  for (const [lang, text] of [
    ['en', 'Plain, carved copy. Avoid gradients.'],
    ['fr', 'Un texte simple et taillé.'],
  ]) {
    const path = join(data, briefPath('woodcut', lang!))
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, JSON.stringify({ woodcut: text }))
  }
  const styled = blankDesign('1080x1080', 'Poster')
  const items = Object.fromEntries(STYLE_ITEMS.map((i) => [i, `${i}-a`])) as Record<
    StyleItem,
    string
  >
  styled.style = { id: 'woodcut', items, version: 1 }
  writeFileSync(join(dir, 'poster.glad'), serializeDesign(styled))
  writeFileSync(join(dir, 'plain.glad'), serializeDesign(blankDesign('1080x1080', 'Plain')))
  const other = { ...styled, style: { ...styled.style, id: 'swiss' } }
  writeFileSync(join(dir, 'swiss.glad'), serializeDesign(other))
  const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off', GLADOFFICE_STYLEPICK_DATA: data }
  return { dir, env }
}

describe('gladoffice guide style', () => {
  it("guide style prints the brief of a design's style", async () => {
    const { dir, env } = setup()
    const en = await run(['guide', 'style', 'poster.glad'], { cwd: dir, env })
    expect(en.code).toBe(0)
    expect(en.stdout).toContain('The document\'s visual style is "woodcut"')
    expect(en.stdout).toContain('Plain, carved copy. Avoid gradients.')
    const fr = await run(['guide', 'style', 'poster.glad', '--lang', 'fr'], { cwd: dir, env })
    expect(fr.stdout).toContain('Un texte simple et taillé.')
    // a language without its own briefs: English, answered in the user's language
    const de = await run(['guide', 'style', 'poster.glad', '--lang', 'de', '--json'], {
      cwd: dir,
      env,
    })
    const { detail } = de.json()
    expect(detail.style.id).toBe('woodcut')
    expect(detail.brief).toBe(
      "Plain, carved copy. Avoid gradients.\n\nAnswer in the user's language.",
    )
  })

  it('guide style refuses a design without a style or a style without a brief', async () => {
    const { dir, env } = setup()
    const plain = await run(['guide', 'style', 'plain.glad', '--json'], { cwd: dir, env })
    expect(plain.code).not.toBe(0)
    expect(plain.json().message).toMatch(/no visual style/)
    const missing = await run(['guide', 'style', 'swiss.glad', '--json'], { cwd: dir, env })
    expect(missing.code).not.toBe(0)
    expect(missing.json().message).toMatch(/no brief for the style swiss/)
  })
})
