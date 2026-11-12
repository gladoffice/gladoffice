// SPDX-License-Identifier: Apache-2.0
// Fixtures for the 3D picture tests (docs/spec/docs-model3d.md).
import { Editor } from '@tiptap/core'
import { buildBlankDocx, parseDocx } from '@gladoffice/docx-engine'
import { fitCamera, posterKeyOf } from '@gladoffice/scene3d-core/embed'
import { editorExtensions } from '../src/editor/extensions'
import { blocksToPmDoc } from '../src/editor/convert'
import type { DocModel3d } from '../src/model3d/picture'

/** a GLB holding only its JSON: one mesh whose box is -1..1 (what glbBounds reads) */
export function tinyGlb(): Uint8Array {
  const json = JSON.stringify({
    asset: { version: '2.0' },
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ componentType: 5126, count: 3, type: 'VEC3', min: [-1, -1, -1], max: [1, 1, 1] }],
  })
  const text = new TextEncoder().encode(json.padEnd(Math.ceil(json.length / 4) * 4, ' '))
  const out = new Uint8Array(20 + text.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, 0x46546c67, true)
  view.setUint32(4, 2, true)
  view.setUint32(8, out.length, true)
  view.setUint32(12, text.length, true)
  view.setUint32(16, 0x4e4f534a, true)
  out.set(text, 20)
  return out
}

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))

/** 1 × 1 PNGs, one per colour, so pictures are told apart by their bytes */
export const PNG_A =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
export const PNG_B =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=='

export function model3d(width = 320, height = 240): DocModel3d {
  const bounds = { center: [0, 0, 0] as [number, number, number], radius: Math.sqrt(3) }
  const camera = fitCamera(bounds, width / height)
  return {
    src: `data:model/gltf-binary;base64,${b64(tinyGlb())}`,
    camera,
    bounds,
    posterOf: posterKeyOf(camera, width / height),
  }
}

/** a 3D picture as Insert makes it */
export function pictureNode(model = model3d(), poster = PNG_A, width = 320, height = 240) {
  return {
    type: 'docProtected',
    attrs: {
      docxIndex: null,
      blockType: 'image',
      label: '3D model',
      imageDataUrl: `data:image/png;base64,${poster}`,
      imageWidthPx: width,
      imageHeightPx: height,
      genImage: { base64: poster, mime: 'image/png', widthPx: width, heightPx: height },
      model3d: model,
    },
  }
}

export async function editorWith(nodes: unknown[], extensions: unknown[] = []) {
  const parsed = await parseDocx(await buildBlankDocx())
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: [...editorExtensions, ...(extensions as never[])],
  })
  editor.commands.setContent(blocksToPmDoc(parsed.blocks) as never)
  editor.commands.insertContentAt(0, nodes as never)
  return { editor, parsed }
}

/** the first 3D picture: its place and node */
export function firstPicture(editor: Editor) {
  let found: { pos: number; attrs: Record<string, unknown> } | null = null
  editor.state.doc.forEach((node, pos) => {
    if (!found && node.attrs.model3d) found = { pos, attrs: node.attrs }
  })
  return found as unknown as { pos: number; attrs: Record<string, unknown> }
}
