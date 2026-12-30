// SPDX-License-Identifier: Apache-2.0
// A Word file opened as the app opens it, changed as the editor would, and saved as the app
// saves it: the plan, the writer, then the field check (docs/spec/docs-source-roundtrip.md,
// Every field written once). The saved body, or the refusal's check.
import {
  parseDocx,
  readSections,
  rtlByStyle,
  saveDocx,
  type SaveOptions,
} from '@gladoffice/docx-engine'
import {
  blocksToPmDoc,
  pmDocOptions,
  pmDocToSavePlan,
  type PmNode,
} from '@gladoffice/docs-core/editor/convert'
import { checkFields, heldFields } from '@gladoffice/docs-core/editor/convert/field-check'
import { PARAGRAPH_MARKUP_KEPT } from '@gladoffice/docs-core/editor/convert/field-refusal'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { Model3dPictures } from '@gladoffice/docs-core/model3d/picture'
import { Editor } from '@tiptap/core'
import JSZip from 'jszip'
import { expect } from 'vitest'
import { buildDocx } from '../../../../packages/docx-engine/tests/helpers/build-docx'
import { MarkdownKeymap } from '../../src/renderer/markdown-keymap'
import { MarkdownMetadata } from '../../src/renderer/markdown-metadata'

type Outcome = { xml: string; bytes: Uint8Array; refused?: undefined } | { refused: string }
type BuildOptions = Parameters<typeof buildDocx>[0]

export const run = (s: string) => `<w:r><w:t xml:space="preserve">${s}</w:t></w:r>`

/** the part `path` of `bytes` changed by `edit` (a writer that loses something) */
export const finisher =
  (edit: (xml: string) => string, path = 'word/document.xml') =>
  async (bytes: Uint8Array): Promise<Uint8Array> => {
    const zip = await JSZip.loadAsync(bytes)
    const xml = await zip.file(path)!.async('string')
    const changed = edit(xml)
    // a finisher that changes nothing tests nothing
    expect(changed).not.toBe(xml)
    zip.file(path, changed)
    return zip.generateAsync({ type: 'uint8array' })
  }

/**
 * `docx` (a body, the file's options, or a file) opened in an editor, `act` done in it (returning its
 * save options, if any), saved as the app saves; `finish` changes the writer's bytes before
 * the check
 */
export async function editAndSave(
  docx: string | BuildOptions | Uint8Array,
  act: (editor: Editor, parsed: Awaited<ReturnType<typeof parseDocx>>) => SaveOptions | void,
  finish?: (bytes: Uint8Array) => Promise<Uint8Array>,
): Promise<Outcome> {
  const source =
    docx instanceof Uint8Array
      ? docx
      : await buildDocx(typeof docx === 'string' ? { bodyXml: docx } : docx)
  const parsed = await parseDocx(source)
  const editor = new Editor({
    element: document.createElement('div'),
    // those of the app's editor (document-editor.svelte.ts)
    extensions: [...editorExtensions, MarkdownMetadata, Model3dPictures, MarkdownKeymap],
    content: blocksToPmDoc(parsed.blocks, readSections(parsed), pmDocOptions(parsed)) as never,
  })
  try {
    const options = act(editor, parsed) ?? {}
    const doc = editor.getJSON() as PmNode
    const { elements } = parsed.extras
    const plan = pmDocToSavePlan(doc, parsed.blocks, elements, undefined, rtlByStyle(parsed))
    const written = await saveDocx(parsed, plan.saveBlocks, options)
    const bytes = finish ? await finish(written) : written
    checkFields(source, bytes, heldFields(doc, options))
    const xml = await (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string')
    return { xml: xml.slice(xml.indexOf('<w:body>'), xml.lastIndexOf('<w:sectPr')), bytes }
  } catch (error) {
    const refused = error as Error & { code?: string; check?: string }
    if (refused.code !== PARAGRAPH_MARKUP_KEPT) throw error
    return { refused: refused.check ?? refused.message }
  } finally {
    editor.destroy()
  }
}

export const saved = (outcome: Outcome): Extract<Outcome, { xml: string }> => {
  if (outcome.refused !== undefined) throw new Error(`refused: ${outcome.refused}`)
  return outcome
}

/** the position just after the first `s` in the editor's text (`offset` into it) */
export function after(editor: Editor, s: string, offset = s.length): number {
  let at = -1
  editor.state.doc.descendants((node, pos) => {
    const i = node.isText ? node.text!.indexOf(s) : -1
    if (at < 0 && i >= 0) at = pos + i + offset
  })
  return at
}
