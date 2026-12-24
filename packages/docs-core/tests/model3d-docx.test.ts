// SPDX-License-Identifier: Apache-2.0
// 3D pictures in a .docx (docs/spec/docs-model3d.md, Storage in DOCX).
import { describe, expect, it, vi } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'

/** how many times a relationships part is parsed (the open pass reads each one once) */
const reads = vi.hoisted(() => ({ count: 0 }))
vi.mock('@gladoffice/scene3d-core/am3d', async (actual) => {
  const am3d = await actual<typeof import('@gladoffice/scene3d-core/am3d')>()
  return {
    ...am3d,
    readRelationships: (...args: Parameters<typeof am3d.readRelationships>) => {
      reads.count++
      return am3d.readRelationships(...args)
    },
  }
})
import { Editor } from '@tiptap/core'
import { model3dXml, readModel3d, type Model3d } from '@gladoffice/scene3d-core/am3d'
import { parseDocx, saveDocx, type ParsedDocFull } from '@gladoffice/docx-engine'
import { repairPackage } from '@gladoffice/ooxml-repair'
import { validateOoxml, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { editorExtensions } from '../src/editor/extensions'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '../src/editor/convert'
import { attachModel3d, openModel3dDocx, saveModel3dDocx } from '../src/model3d/docx'
import { mayHoldModel3d, type DocModel3d } from '../src/model3d/picture'
import { editorWith, model3d, PNG_A, PNG_B, pictureNode, tinyGlb } from './model3d-helpers'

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

  it('two models whose pictures share one relationship each open with their own model', async () => {
    const a = model3d()
    const b = { ...model3d(), camera: { ...a.camera, azimuth: a.camera.azimuth + 1 } }
    const { editor, parsed } = await editorWith([pictureNode(a), pictureNode(b, PNG_B)])
    const files = unzipSync(await save(editor, parsed))
    const doc = strFromU8(files['word/document.xml']!)
    const embeds = [...doc.matchAll(/<mc:Fallback>[\s\S]*?r:embed="([^"]*)"/g)].map((m) => m[1]!)
    expect(new Set(embeds).size).toBe(2)
    // another producer points both fallbacks at one picture
    const last = doc.lastIndexOf(`r:embed="${embeds[1]}"`)
    files['word/document.xml'] = strToU8(
      doc.slice(0, last) +
        `r:embed="${embeds[0]}"` +
        doc.slice(last + `r:embed="${embeds[1]}"`.length),
    )
    const { pictures } = await open(zipSync(files))
    const cameras = pictures.map((p) => (p.attrs.model3d as DocModel3d).camera.azimuth)
    expect(cameras).toHaveLength(2)
    expect(cameras[0]).toBeCloseTo(a.camera.azimuth, 4)
    expect(cameras[1]).toBeCloseTo(b.camera.azimuth, 4)
    editor.destroy()
  })

  it('a deleted model takes its pictures with it, also the one that only its am3d block named', async () => {
    const { editor, parsed } = await editorWith([pictureNode(), pictureNode(model3d(), PNG_B)])
    const files = unzipSync(await save(editor, parsed))
    const doc = strFromU8(files['word/document.xml']!)
    const [first, second] = [...doc.matchAll(/<a:blip\b[^>]*r:embed="([^"]*)"/g)].map((m) => m[1]!)
    // the second model's block has a picture of its own, its fallback the first one's
    files['word/document.xml'] = strToU8(
      doc.replaceAll(`<a:blip r:embed="${second}"`, `<a:blip r:embed="${first}"`),
    )
    const { parsed: opened } = await open(zipSync(files))
    const saved = unzipSync(await saveDocx(opened, [], {}))
    expect(Object.keys(saved).filter((path) => path.startsWith('word/media/'))).toEqual([])
    editor.destroy()
  })

  it('a plain picture naming the same picture relationship as a model stays a plain picture', async () => {
    const { editor, parsed } = await editorWith([pictureNode(model3d())])
    const files = unzipSync(await save(editor, parsed))
    const doc = strFromU8(files['word/document.xml']!)
    const fallback = /<mc:Fallback>([\s\S]*?)<\/mc:Fallback>/.exec(doc)![1]!
    // another producer shows the poster again as an ordinary picture after the model
    const sect = doc.lastIndexOf('<w:sectPr')
    files['word/document.xml'] = strToU8(
      `${doc.slice(0, sect)}<w:p><w:r>${fallback}</w:r></w:p>${doc.slice(sect)}`,
    )
    const { pictures } = await open(zipSync(files))
    expect(pictures).toHaveLength(2)
    expect(pictures.map((p) => Boolean(p.attrs.model3d))).toEqual([true, false])
    editor.destroy()
  })

  it('a shared picture relationship written with a closing tag keeps the model', async () => {
    const { editor, parsed } = await editorWith([pictureNode(model3d())])
    const files = unzipSync(await save(editor, parsed))
    const doc = strFromU8(files['word/document.xml']!)
    const fallback = /<mc:Fallback>([\s\S]*?)<\/mc:Fallback>/.exec(doc)![1]!
    const sect = doc.lastIndexOf('<w:sectPr')
    files['word/document.xml'] = strToU8(
      `${doc.slice(0, sect)}<w:p><w:r>${fallback}</w:r></w:p>${doc.slice(sect)}`,
    )
    // another producer writes every relationship as <Relationship …></Relationship>
    const rels = strFromU8(files['word/_rels/document.xml.rels']!)
    files['word/_rels/document.xml.rels'] = strToU8(
      rels.replace(/<Relationship\b([^>]*?)\s*\/>/g, '<Relationship$1></Relationship>'),
    )
    const re = await open(zipSync(files))
    expect(re.pictures.map((p) => Boolean(p.attrs.model3d))).toEqual([true, false])
    // the opened package keeps no old GLB relationship or part: saved again, one model, one GLB
    const pass = unzipSync(openModel3dDocx(zipSync(files))!.bytes)
    expect(strFromU8(pass['word/_rels/document.xml.rels']!)).not.toContain('model3d')
    expect(Object.keys(pass).filter((p) => p.endsWith('.glb'))).toEqual([])
    const again = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
    })
    again.commands.setContent(re.json as never)
    const twice = unzipSync(await save(again, re.parsed))
    expect(Object.keys(twice).filter((p) => p.endsWith('.glb'))).toHaveLength(1)
    expect(
      strFromU8(twice['word/_rels/document.xml.rels']!).match(/relationships\/model3d"/g),
    ).toHaveLength(1)
    editor.destroy()
    again.destroy()
  })

  it('a GLB another part also names is kept when the body model opens', async () => {
    const { editor, parsed } = await editorWith([pictureNode(model3d())])
    const files = unzipSync(await save(editor, parsed))
    // a header names the same model part through a relationship of its own
    files['word/_rels/header1.xml.rels'] = strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.microsoft.com/office/2017/06/relationships/model3d" Target="media/model3d1.glb"></Relationship></Relationships>',
    )
    const pass = unzipSync(openModel3dDocx(zipSync(files))!.bytes)
    expect(strFromU8(pass['word/_rels/document.xml.rels']!)).not.toContain('model3d')
    expect(pass['word/media/model3d1.glb']).toEqual(tinyGlb())
    editor.destroy()
  })

  it('a GLB named by a single-quoted or package-level relationship is kept when the body model opens', async () => {
    const { editor, parsed } = await editorWith([pictureNode(model3d())])
    const saved = unzipSync(await save(editor, parsed))
    const TYPE = 'http://schemas.microsoft.com/office/2017/06/relationships/model3d'
    const variants: Record<string, string> = {
      // a header's relationship with single-quoted attributes
      'word/_rels/header1.xml.rels': `<Relationship Id='rId1' Type='${TYPE}' Target='media/model3d1.glb'/>`,
      // a package relationship: its target resolves from the package root
      '_rels/.rels': `<Relationship Id="rId9" Type="${TYPE}" Target="word/media/model3d1.glb"/>`,
    }
    for (const [path, relationship] of Object.entries(variants)) {
      const files = { ...saved }
      const before = saved[path]
        ? strFromU8(saved[path])
        : '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>'
      files[path] = strToU8(before.replace('</Relationships>', `${relationship}</Relationships>`))
      const pass = unzipSync(openModel3dDocx(zipSync(files))!.bytes)
      expect(pass['word/media/model3d1.glb'], path).toEqual(tinyGlb())
    }
    editor.destroy()
  })

  it('a GLB a namespace-prefixed relationship names is kept when the body model opens', async () => {
    const { editor, parsed } = await editorWith([pictureNode(model3d())])
    const files = unzipSync(await save(editor, parsed))
    // a header shares the body's GLB through a relationship written with a prefix
    files['word/_rels/header1.xml.rels'] = strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><pkg:Relationships xmlns:pkg="http://schemas.openxmlformats.org/package/2006/relationships"><pkg:Relationship Id="rId1" Type="http://schemas.microsoft.com/office/2017/06/relationships/model3d" Target="media/model3d1.glb"/></pkg:Relationships>',
    )
    const pass = unzipSync(openModel3dDocx(zipSync(files))!.bytes)
    expect(strFromU8(pass['word/_rels/document.xml.rels']!)).not.toContain('model3d')
    expect(pass['word/media/model3d1.glb']).toEqual(tinyGlb())
    editor.destroy()
  })

  it('a new relationship id never repeats one written in single quotes or in another form', async () => {
    const RELS = 'word/_rels/document.xml.rels'
    const LINK = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink'
    /** the relationships part with a single-quoted rIdN+1 and an id of another form ending in N+2 */
    const crowded = (rels: string) => {
      const max = Math.max(...[...rels.matchAll(/\bId="rId(\d+)"/g)].map((m) => +m[1]!))
      return rels.replace(
        '</Relationships>',
        `<Relationship Id='rId${max + 1}' Type='${LINK}' Target='https://example.com/a' TargetMode='External'/>` +
          `<Relationship Id="link${max + 2}" Type="${LINK}" Target="https://example.com/b" TargetMode="External"/></Relationships>`,
      )
    }
    const idsOf = (rels: string) =>
      [...rels.matchAll(/\bId\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((m) => m[1] ?? m[2])

    // save: the GLB's relationship is new
    const { editor, parsed } = await editorWith([pictureNode(model3d())])
    const json = editor.getJSON() as PmNode
    const plan = pmDocToSavePlan(json, parsed.blocks, parsed.extras.elements)
    const engine = unzipSync(await saveDocx(parsed, plan.saveBlocks, {}))
    engine[RELS] = strToU8(crowded(strFromU8(engine[RELS]!)))
    const saved = unzipSync(saveModel3dDocx(zipSync(engine), json as never))
    const savedIds = idsOf(strFromU8(saved[RELS]!))
    expect(new Set(savedIds).size).toBe(savedIds.length)
    expect(strFromU8(saved[RELS]!)).toContain('relationships/model3d"')

    // open: a picture relationship another drawing shares gets a copy of its own
    const doc = strFromU8(saved['word/document.xml']!)
    const fallback = /<mc:Fallback>([\s\S]*?)<\/mc:Fallback>/.exec(doc)![1]!
    const sect = doc.lastIndexOf('<w:sectPr')
    saved['word/document.xml'] = strToU8(
      `${doc.slice(0, sect)}<w:p><w:r>${fallback}</w:r></w:p>${doc.slice(sect)}`,
    )
    saved[RELS] = strToU8(crowded(strFromU8(saved[RELS]!)))
    const pass = unzipSync(openModel3dDocx(zipSync(saved))!.bytes)
    const openedIds = idsOf(strFromU8(pass[RELS]!))
    expect(new Set(openedIds).size).toBe(openedIds.length)
    const embeds = [...strFromU8(pass['word/document.xml']!).matchAll(/r:embed="([^"]*)"/g)]
    expect(new Set(embeds.map((m) => m[1])).size).toBe(2)
    editor.destroy()
  })

  it('a plain copy of the poster before the model stays a plain picture after open and save', async () => {
    const { editor, parsed } = await editorWith([pictureNode(model3d())])
    const files = unzipSync(await save(editor, parsed))
    const doc = strFromU8(files['word/document.xml']!)
    const fallback = /<mc:Fallback>([\s\S]*?)<\/mc:Fallback>/.exec(doc)![1]!
    // another producer shows the poster as an ordinary picture before the model
    files['word/document.xml'] = strToU8(
      doc.replace('<w:body>', `<w:body><w:p><w:r>${fallback}</w:r></w:p>`),
    )
    const re = await open(zipSync(files))
    expect(re.pictures.map((p) => Boolean(p.attrs.model3d))).toEqual([false, true])
    const again = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
    })
    again.commands.setContent(re.json as never)
    const back = await open(await save(again, re.parsed))
    expect(back.pictures.map((p) => Boolean(p.attrs.model3d))).toEqual([false, true])
    editor.destroy()
    again.destroy()
  })

  it('each relationships part is read once when many body models open', async () => {
    const { editor, parsed } = await editorWith(
      Array.from({ length: 6 }, (_, i) =>
        pictureNode({ ...model3d(), camera: { ...model3d().camera, azimuth: i } }),
      ),
    )
    const files = unzipSync(await save(editor, parsed))
    const parts = Object.keys(files).filter((path) => path.endsWith('.rels')).length
    reads.count = 0
    openModel3dDocx(zipSync(files))
    // the body's part once for its targets, then every part once for what it still names
    expect(reads.count).toBeLessThanOrEqual(parts + 1)
    editor.destroy()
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

  it('a Word 3D model beside text is saved back as received, with its GLB part and relationship', async () => {
    const { editor, parsed } = await editorWith([pictureNode()])
    const files = unzipSync(await save(editor, parsed))
    const doc = strFromU8(files['word/document.xml']!)
    const run =
      /<w:r>(?:(?!<w:r>)[\s\S])*?<mc:AlternateContent[\s\S]*?<\/mc:AlternateContent><\/w:r>/.exec(
        doc,
      )![0]
    const beside = `<w:p><w:r><w:t>Beside</w:t></w:r>${run}</w:p>`
    files['word/document.xml'] = strToU8(doc.replace('<w:body>', `<w:body>${beside}`))
    const re = await open(zipSync(files))
    const again = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
    })
    again.commands.setContent(re.json as never)
    // an unrelated edit, so the document is written again
    again.commands.insertContentAt(again.state.doc.content.size, {
      type: 'docParagraph',
      content: [{ type: 'text', text: 'Added later' }],
    })
    const saved = unzipSync(await save(again, re.parsed))
    const out = strFromU8(saved['word/document.xml']!)
    expect(out).toContain('Added later')
    // the paragraph's runs as they came (save gives the paragraph a w14:paraId)
    expect(out).toContain(beside.slice('<w:p>'.length))
    const glbRId = /<am3d:model3d\b[^>]*\br:embed="([^"]*)"/.exec(beside)![1]!
    const rel = new RegExp(`<Relationship\\b[^>]*\\bId="${glbRId}"[^>]*>`).exec(
      strFromU8(saved['word/_rels/document.xml.rels']!),
    )?.[0]
    expect(rel).toContain('relationships/model3d"')
    const target = /Target="([^"]*)"/.exec(rel!)![1]!
    expect(saved[`word/${target}`]).toEqual(tinyGlb())
    expect(strFromU8(saved['[Content_Types].xml']!)).toContain(
      '<Default Extension="glb" ContentType="model/gltf-binary"/>',
    )
    editor.destroy()
    again.destroy()
  })

  it('a Word-made model keeps its transform, lights and extension data through open and save', async () => {
    const { editor, parsed } = await editorWith([pictureNode()])
    const files = unzipSync(await save(editor, parsed))
    const DOC = 'word/document.xml'
    const relsXml = strFromU8(files['word/_rels/document.xml.rels']!)
    const doc = strFromU8(files[DOC]!)
    const alt = /<mc:AlternateContent[\s\S]*?<\/mc:AlternateContent>/.exec(doc)![0]
    const madeByUs = readModel3d(alt, { slidePath: DOC, relsXml })!
    // what Word 365 writes for a model it inserted (the spec marks its frame [unverified])
    const word: Model3d = {
      ...madeByUs,
      raster: { rName: 'Office3DRenderer', rVer: '16.0.8326' },
      transform: {
        meterPerModelUnit: { n: 300000, d: 1000000 },
        preTrans: [-3600000, 120000, 0],
        rot: [0, 1800000, 0],
      },
      viewport: { type: 'object', size: 5418666 },
      ambientLight: {
        color: { type: 'scrgb', r: 50000, g: 50000, b: 50000 },
        illuminance: { n: 1, d: 2 },
      },
      lights: [
        {
          type: 'directional',
          color: { type: 'srgb', val: 'FFFFFF' },
          illuminance: { n: 3, d: 1 },
          pos: [0, 36000000, 36000000],
          lookAt: [0, 0, 0],
          angularRad: 600000,
        },
      ],
      extLst:
        '<a:ext uri="{E9DE012E-A134-456F-84FE-255F9AAD75C6}"><a3danim:posterFrame xmlns:a3danim="http://schemas.microsoft.com/office/drawing/2018/animation/model3d" animId="0"/></a:ext>' +
        // text String.replace would expand
        `<a:ext uri="{11111111-2222-3333-4444-555555555555}"><x:y xmlns:x="urn:x" name="$'$$"/></a:ext>`,
    }
    const modelEl = /<am3d:model3d\b[\s\S]*?<\/am3d:model3d>/.exec(alt)![0]
    const glbRId = /r:embed="([^"]*)"/.exec(modelEl)![1]!
    const rasterRId = /<am3d:blip r:embed="([^"]*)"/.exec(modelEl)![1]!
    files[DOC] = strToU8(doc.replace(modelEl, () => model3dXml(word, glbRId, rasterRId)))

    const re = await open(zipSync(files))
    expect(re.pictures.filter((p) => p.attrs.model3d)).toHaveLength(1)
    const again = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
    })
    again.commands.setContent(re.json as never)
    const saved = unzipSync(await save(again, re.parsed))
    const out = strFromU8(saved[DOC]!)
    const back = readModel3d(/<mc:AlternateContent[\s\S]*?<\/mc:AlternateContent>/.exec(out)![0], {
      slidePath: DOC,
      relsXml: strFromU8(saved['word/_rels/document.xml.rels']!),
    })!
    expect(back.transform).toEqual(word.transform)
    expect(back.viewport).toEqual(word.viewport)
    expect(back.ambientLight).toEqual(word.ambientLight)
    expect(back.lights).toEqual(word.lights)
    expect(back.extLst).toBe(word.extLst)
    expect(back.camera).toEqual(word.camera)
    expect(saved[back.glbPartPath]).toEqual(tinyGlb())
    editor.destroy()
    again.destroy()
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

describe('3D open pass on a hostile package', () => {
  /** a zip whose `word/media/big.glb` declares `declared` bytes in the central directory */
  function lyingZip(declared: number): Uint8Array {
    const doc = `<w:document xmlns:am3d="http://schemas.microsoft.com/office/drawing/2017/model3d"><w:body/></w:document>`
    const zip = zipSync(
      {
        'word/document.xml': strToU8(doc),
        'word/_rels/document.xml.rels': strToU8('<Relationships/>'),
        'word/media/big.glb': [new Uint8Array(4096), { level: 6 }],
      },
      { level: 6 },
    )
    const view = new DataView(zip.buffer)
    for (let i = zip.length - 22; i >= 0; i--) {
      if (view.getUint32(i, true) !== 0x02014b50) continue
      const nameLength = view.getUint16(i + 28, true)
      const name = strFromU8(zip.subarray(i + 46, i + 46 + nameLength))
      if (name === 'word/media/big.glb') view.setUint32(i + 24, declared, true)
    }
    return zip
  }

  it('a part declaring more than the engine allows is refused before it is unpacked', () => {
    expect(() => openModel3dDocx(lyingZip(300 * 1024 * 1024))).toThrow(/zip rejected/)
  })
})
