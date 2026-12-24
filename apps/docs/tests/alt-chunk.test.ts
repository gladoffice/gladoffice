// SPDX-License-Identifier: Apache-2.0
// HTML w:altChunk parts: shown through the HTML import, saved as the chunk while
// untouched and as native content once edited (docs/spec/docs-alt-chunks.md).
import JSZip from 'jszip'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { parseDocx, saveDocx, setAltChunkHtmlConverter } from '@gladoffice/docx-engine'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import {
  blocksToPmDoc,
  pmDocOptions,
  pmDocToSavePlan,
  type PmNode,
} from '@gladoffice/docs-core/editor/convert'
import { buildDocx, TINY_PNG_BASE64 } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { htmlToDocxBytes } from '../src/renderer/html-import'
import { altChunkNumbering } from '../src/renderer/numbering-actions'
import { EMPTY_PENDING_NUMBERING } from '../src/renderer/doc-state'

const CHUNK_REL =
  '<Relationship Id="rIdChunk" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/aFChunk" Target="/word/afchunk.htm"/>'
const HTML =
  '<!DOCTYPE html><html><head><style>p{color:red}</style></head><body>' +
  '<h1>Chunk title</h1><p>Chunk <strong>bold</strong> text.</p>' +
  '<ul><li>First item</li><li>Second item</li></ul>' +
  '<table><tr><th>Col 1</th><th>Col 2</th></tr><tr><td>A</td><td>B</td></tr></table>' +
  '<script>window.ran = true</script></body></html>'

function hostDocx(html = HTML) {
  return buildDocx({
    withNumbering: true,
    bodyXml:
      '<w:p><w:r><w:t>Before the chunk</w:t></w:r></w:p><w:altChunk r:id="rIdChunk"/>' +
      '<w:p><w:r><w:t>After the chunk</w:t></w:r></w:p>',
    extraRels: CHUNK_REL,
    extraParts: [{ path: 'word/afchunk.htm', xml: html, contentType: 'text/html' }],
  })
}

const editors: Editor[] = []
beforeEach(() => setAltChunkHtmlConverter((html) => htmlToDocxBytes(html, { unmergeCells: true })))
afterEach(() => {
  setAltChunkHtmlConverter(null)
  for (const editor of editors.splice(0)) editor.destroy()
  vi.unstubAllGlobals()
})

async function open(bytes: Uint8Array) {
  const parsed = await parseDocx(bytes)
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks, undefined, pmDocOptions(parsed)),
  })
  editors.push(editor)
  return { parsed, json: editor.getJSON() as PmNode }
}

async function save(parsed: Awaited<ReturnType<typeof parseDocx>>, json: PmNode) {
  const plan = pmDocToSavePlan(json, parsed.blocks, parsed.extras.elements)
  const bytes = await saveDocx(parsed, plan.saveBlocks, {
    numbering: altChunkNumbering(
      EMPTY_PENDING_NUMBERING,
      parsed.numbering,
      plan.materializedNumIds ?? [],
    ),
  })
  const zip = await JSZip.loadAsync(bytes)
  return {
    bytes,
    xml: await zip.file('word/document.xml')!.async('string'),
    numbering: await zip.file('word/numbering.xml')!.async('string'),
    reparsed: await parseDocx(bytes, { expandAltChunks: false }),
  }
}

const text = (node: PmNode): string =>
  node.text ?? (node.content ?? []).map(text).join(node.type === 'doc' ? '\n' : '')
const visibleText = (blocks: Awaited<ReturnType<typeof parseDocx>>['blocks']) =>
  blocks
    .filter((block) => !block.hidden)
    .map((block) =>
      block.table
        ? block.table.rows
            .map((row) =>
              row
                .map((cell) =>
                  cell.richParas?.map((p) => p.runs?.map((r) => r.text).join('')).join(''),
                )
                .join('|'),
            )
            .join('/')
        : (block.runs ?? []).map((run) => run.text).join(''),
    )

describe('HTML w:altChunk', () => {
  it('converts an HTML altChunk into paragraphs, lists and tables', async () => {
    const { parsed } = await open(await hostDocx())
    const blocks = parsed.blocks.filter((block) => !block.hidden)
    expect(blocks.map((block) => block.type)).toEqual([
      'paragraph',
      'heading',
      'paragraph',
      'listItem',
      'listItem',
      'table',
      'paragraph',
    ])
    expect(blocks.map((block) => !!block.altChunk)).toEqual([
      false,
      true,
      true,
      true,
      true,
      true,
      false,
    ])
    expect(blocks[2].runs?.find((run) => run.text === 'bold')?.bold).toBe(true)
    expect(visibleText(parsed.blocks)).toContain('Col 1|Col 2/A|B')
    expect(JSON.stringify(parsed.blocks)).not.toContain('window.ran')
    expect((globalThis as { ran?: boolean }).ran).toBeUndefined()
  })

  it('keeps data images and never requests remote ones', async () => {
    const fetch = vi.fn(async () => new Response())
    vi.stubGlobal('fetch', fetch)
    vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1, close() {} }))
    const { parsed } = await open(
      await hostDocx(
        `<p>Inline <img alt="local" src="data:image/png;base64,${TINY_PNG_BASE64}"></p>` +
          '<p><img alt="remote" src="https://example.com/remote.png"></p>',
      ),
    )
    const serialized = JSON.stringify(parsed.blocks)
    expect(serialized).toContain(TINY_PNG_BASE64.slice(0, 40))
    expect(serialized).not.toContain('example.com')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('shows merged altChunk table cells unmerged', async () => {
    const { parsed } = await open(
      await hostDocx(
        '<table><tr><td colspan="2">Merged</td></tr><tr><td>Left</td><td>Right</td></tr></table>',
      ),
    )
    const table = parsed.blocks.find((block) => block.table)
    expect(table?.altChunk).toBe(true)
    expect(visibleText(parsed.blocks).join(' ')).toContain('Merged')
    expect(visibleText(parsed.blocks).join(' ')).toContain('Left|Right')
  })

  it('an untouched altChunk saves byte-identical', async () => {
    const bytes = await hostDocx()
    const { parsed, json } = await open(bytes)
    const plan = pmDocToSavePlan(json, parsed.blocks, parsed.extras.elements)
    expect(plan.materializedNumIds).toBeUndefined()
    const saved = await saveDocx(parsed, plan.saveBlocks)
    expect(Buffer.from(saved).equals(Buffer.from(bytes))).toBe(true)
  })

  it('an edit outside the chunk keeps the chunk element', async () => {
    const { parsed, json } = await open(await hostDocx())
    json.content![0] = {
      ...json.content![0],
      content: [{ type: 'text', text: 'Edited before' }],
    }
    const out = await save(parsed, json)
    expect(out.xml.match(/<w:altChunk/g)).toHaveLength(1)
    expect(out.xml).toContain('Edited before')
    expect(out.xml).not.toContain('Chunk title')
  })

  it('editing one altChunk block materializes the whole chunk and keeps the others', async () => {
    const { parsed, json } = await open(await hostDocx())
    const index = json.content!.findIndex((node) => text(node).includes('Chunk bold text'))
    json.content![index] = {
      ...json.content![index],
      content: [{ type: 'text', text: 'Edited chunk text.' }],
    }
    const out = await save(parsed, json)
    expect(out.xml).not.toContain('<w:altChunk')
    expect(visibleText(out.reparsed.blocks)).toEqual([
      'Before the chunk',
      'Chunk title',
      'Edited chunk text.',
      'First item',
      'Second item',
      'Col 1|Col 2/A|B',
      'After the chunk',
    ])
    // the chunk's part holds the text from before the edit
    const files = Object.keys((await JSZip.loadAsync(out.bytes)).files)
    expect(files).not.toContain('word/afchunk.htm')
  })

  it('deleting an altChunk block materializes the rest of the chunk', async () => {
    const { parsed, json } = await open(await hostDocx())
    json.content = json.content!.filter((node) => !text(node).includes('Chunk title'))
    const out = await save(parsed, json)
    expect(out.xml).not.toContain('<w:altChunk')
    expect(visibleText(out.reparsed.blocks)).toEqual([
      'Before the chunk',
      'Chunk bold text.',
      'First item',
      'Second item',
      'Col 1|Col 2/A|B',
      'After the chunk',
    ])
  })

  it('a materialized altChunk list keeps its numbering', async () => {
    const { parsed, json } = await open(await hostDocx())
    const index = json.content!.findIndex((node) => text(node) === 'First item')
    const numId = String(json.content![index].attrs?.numId)
    expect(parsed.numbering.get(numId)?.abstractNumId).toMatch(/^altChunk/)
    json.content![index] = {
      ...json.content![index],
      content: [{ type: 'text', text: 'First item, edited' }],
    }
    const out = await save(parsed, json)
    expect(out.numbering).toContain(`<w:num w:numId="${numId}">`)
    const items = out.reparsed.blocks.filter((block) => block.type === 'listItem')
    expect(items.map((block) => block.list?.numId)).toEqual([numId, numId])
    expect(out.reparsed.numbering.get(numId)?.levels[0]?.numFmt).toBe('bullet')
  })
})
