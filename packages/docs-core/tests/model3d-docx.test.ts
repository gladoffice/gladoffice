// SPDX-License-Identifier: Apache-2.0
// 3D pictures in a .docx (docs/spec/docs-model3d.md, Storage in DOCX).
import { describe, expect, it } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { Editor } from '@tiptap/core'
import { parseDocx, saveDocx, type ParsedDocFull } from '@gladoffice/docx-engine'
import { repairPackage } from '@gladoffice/ooxml-repair'
import { validateOoxml, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { editorExtensions } from '../src/editor/extensions'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '../src/editor/convert'
import { attachModel3d, openModel3dDocx, saveModel3dDocx } from '../src/model3d/docx'
import { mayHoldModel3d, type DocModel3d } from '../src/model3d/picture'
import { editorWith, model3d, PNG_A, pictureNode, tinyGlb } from './model3d-helpers'

async function save(editor: Editor, parsed: ParsedDocFull): Promise<Uint8Array> {
  const json = editor.getJSON() as PmNode
  const plan = pmDocToSavePlan(json, parsed.blocks, parsed.extras.elements)
  const bytes = await saveDocx(parsed, plan.saveBlocks, {})
  return repairPackage(saveModel3dDocx(bytes, json as never), 'docx')
}

/** open as the Docs app does: the 3D pass, the engine, then the models on their pictures */
async function open(bytes: Uint8Array) {
  const pass = mayHoldModel3d(bytes) ? openModel3dDocx(bytes) : null
  const parsed = await parseDocx(pass?.bytes ?? bytes)
  const json = blocksToPmDoc(parsed.blocks) as { content?: PmNode[] }
  if (pass) attachModel3d(json as never, parsed.blocks, pass.found)
  const pictures = (json.content ?? []).filter(
    (n) => (n as { attrs?: Record<string, unknown> }).attrs?.blockType === 'image',
  ) as unknown as { attrs: Record<string, unknown> }[]
  return { parsed, json, pictures }
}

describe('3D pictures in docx', () => {
  it('a 3D picture saves as a picture with its model and opens again with the same model and camera', async () => {
    const model = model3d()
    const { editor, parsed } = await editorWith([pictureNode(model)])
    const bytes = await save(editor, parsed)
    const files = unzipSync(bytes)
    const doc = strFromU8(files['word/document.xml']!)
    expect(doc).toContain(
      '<mc:Choice xmlns:am3d="http://schemas.microsoft.com/office/drawing/2017/model3d" Requires="am3d">',
    )
    expect(doc).toContain('<am3d:raster rName="GladOffice" rVer="1.0">')
    expect(strFromU8(files['word/_rels/document.xml.rels']!)).toContain(
      'Type="http://schemas.microsoft.com/office/2017/06/relationships/model3d" Target="media/model3d1.glb"',
    )
    expect(strFromU8(files['[Content_Types].xml']!)).toContain(
      '<Default Extension="glb" ContentType="model/gltf-binary"/>',
    )
    expect(files['word/media/model3d1.glb']).toEqual(tinyGlb())

    const { pictures } = await open(bytes)
    expect(pictures).toHaveLength(1)
    const back = pictures[0]!.attrs.model3d as DocModel3d
    expect(back.src).toBe(model.src)
    for (const k of ['azimuth', 'elevation', 'distance', 'fov'] as const)
      expect(back.camera[k]).toBeCloseTo(model.camera[k], 4)
    back.camera.target.forEach((v, i) => expect(v).toBeCloseTo(model.camera.target[i]!, 4))
    expect(back.bounds.radius).toBeCloseTo(Math.sqrt(3))
    expect(back.posterOf).toBeTruthy()
    expect(pictures[0]!.attrs.imageDataUrl).toContain(PNG_A.slice(0, 40))

    // saved again unchanged: one model, one GLB part
    const { editor: again, parsed: reparsed } = await (async () => {
      const re = await open(bytes)
      const ed = new Editor({
        element: document.createElement('div'),
        extensions: editorExtensions,
      })
      ed.commands.setContent(re.json as never)
      return { editor: ed, parsed: re.parsed }
    })()
    const twice = unzipSync(await save(again, reparsed))
    expect(Object.keys(twice).filter((p) => p.endsWith('.glb'))).toEqual([
      'word/media/model3d1.glb',
    ])
    expect(strFromU8(twice['word/document.xml']!).match(/<am3d:model3d /g)).toHaveLength(1)
    editor.destroy()
    again.destroy()
  })

  it('a 3D picture is a plain picture to a reader that ignores the extension', async () => {
    const { editor, parsed } = await editorWith([pictureNode()])
    const files = unzipSync(await save(editor, parsed))
    // markup compatibility: a reader without am3d takes mc:Fallback
    files['word/document.xml'] = strToU8(
      strFromU8(files['word/document.xml']!).replace(
        /<mc:AlternateContent\b[^>]*>[\s\S]*?<mc:Fallback>([\s\S]*?)<\/mc:Fallback><\/mc:AlternateContent>/g,
        '$1',
      ),
    )
    const plain = await parseDocx(zipSync(files))
    const image = plain.blocks.find((b) => b.type === 'image')
    expect(image?.imageDataUrl).toContain(PNG_A.slice(0, 40))
    editor.destroy()
  })

  it('a stale poster is written without am3d:raster and opens stale', async () => {
    const model = { ...model3d(), posterOf: 'another view' }
    const { editor, parsed } = await editorWith([pictureNode(model)])
    const bytes = await save(editor, parsed)
    expect(strFromU8(unzipSync(bytes)['word/document.xml']!)).not.toContain('am3d:raster')
    const { pictures } = await open(bytes)
    expect((pictures[0]!.attrs.model3d as DocModel3d).posterOf).toBeUndefined()
    editor.destroy()
  })

  it('a Word 3D model alone in its paragraph opens as a 3D picture', async () => {
    const { editor, parsed } = await editorWith([pictureNode()])
    const files = unzipSync(await save(editor, parsed))
    // text beside the model: the paragraph stays as Word wrote it
    const doc = strFromU8(files['word/document.xml']!)
    const run =
      /<w:r>(?:(?!<w:r>)[\s\S])*?<mc:AlternateContent[\s\S]*?<\/mc:AlternateContent><\/w:r>/.exec(
        doc,
      )![0]
    files['word/document.xml'] = strToU8(
      doc.replace('<w:body>', `<w:body><w:p><w:r><w:t>Beside</w:t></w:r>${run}</w:p>`),
    )
    const { pictures, parsed: opened } = await open(zipSync(files))
    expect(pictures.filter((p) => p.attrs.model3d)).toHaveLength(1)
    // the paragraph with text is read as before, its model kept in its XML
    expect(opened.blocks[0]!.type).not.toBe('image')
    expect(opened.blocks[0]!.originalXml).toContain('am3d:model3d')
    editor.destroy()
  })

  it.skipIf(!xmllintAvailable())(
    'a 3D picture written by Docs passes the OOXML schema without the am3d content',
    async () => {
      const { editor, parsed } = await editorWith([pictureNode()])
      const problems = await validateOoxml(await save(editor, parsed))
      expect(problems).toEqual([])
      editor.destroy()
    },
  )
})
