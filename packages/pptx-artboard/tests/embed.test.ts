// SPDX-License-Identifier: Apache-2.0
// Embeds (docs/spec/editors.md, Embeds): PowerPoint has no web content.
import { describe, expect, it } from 'vitest'
import {
  createDocument,
  createEmbed,
  isEmbedError,
  parseEmbedCode,
} from '@gladoffice/artboard/model'
import { openPptx } from '@gladoffice/pptx-engine'
import { exportLosses, exportPptx } from '../src/index'

const code = (text: string) => {
  const parsed = parseEmbedCode(text)
  if (isEmbedError(parsed)) throw new Error(parsed.error)
  return parsed
}

describe('embeds in pptx', () => {
  it('writes an embed to pptx as a linked box', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Embed' })
    const embed = createEmbed(
      code(
        '<iframe width="560" height="315" src="https://www.youtube-nocookie.com/embed/abc" title="Launch film"></iframe>',
      ),
      { x: 100, y: 100, width: 960, height: 540 },
    )
    doc.pages[0]!.elements.push(embed)
    const { bytes, notice } = await exportPptx(doc)
    expect(exportLosses(notice)).toMatchObject({ lost: [], leftOut: ['Embed'] })
    const opened = await openPptx(bytes)
    const xml = new TextDecoder().decode(opened.archive.entries.get('ppt/slides/slide1.xml')!)
    expect(xml).toContain('youtube-nocookie.com')
    expect(xml).toContain('Launch film')
    expect(xml).toMatch(/<a:hlinkClick\b/)
    const rels = new TextDecoder().decode(
      opened.archive.entries.get('ppt/slides/_rels/slide1.xml.rels')!,
    )
    expect(rels).toContain('https://www.youtube-nocookie.com/embed/abc')
  })
})
