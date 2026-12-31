// SPDX-License-Identifier: Apache-2.0
// Translate document in Docs (docs/spec/translate-document.md), with a scripted provider.
import JSZip from 'jszip'
import { flushSync } from 'svelte'
import { expect, it, vi } from 'vitest'
import { DocumentChangedError } from '@gladoffice/ai-web/translate-document'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { PLACES } from '../../../packages/docx-engine/tests/helpers/tracked-places'
import { documentTexts, translateOpenDocument } from '../src/renderer/translate-document'
import { fixture } from './helpers/agent-controller-fixture'

/** upper case, each text's marks kept */
const askLoudly = async ({ text }: { text: string }) => {
  const texts = JSON.parse(text) as { id: string; text: string }[]
  return JSON.stringify(texts.map((each) => ({ ...each, text: each.text.toUpperCase() })))
}

/** a body with bold in it, a header and a footnote, each saying "Text"; `more`: parts to add */
async function open(body = '', more?: (typeof PLACES)[string]) {
  const plain = (xml?: string) =>
    (xml ?? '').replace(/<w:ins\b.*?<\/w:ins>|<w:del\b.*?<\/w:del>/g, '')
  const note = PLACES.footnote!
  const bytes = new Uint8Array(
    await buildDocx({
      ...note,
      bodyXml:
        '<w:p><w:r><w:t xml:space="preserve">Read </w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>this</w:t></w:r></w:p>' +
        body +
        plain(note.bodyXml),
      extraParts: [
        ...note.extraParts!.map((part) => ({ ...part, xml: plain(part.xml) })),
        ...(more?.extraParts ?? []).map((part) => ({ ...part, xml: plain(part.xml) })),
      ],
      extraRels: (note.extraRels ?? '') + (more?.extraRels ?? ''),
      headerXml: plain(PLACES.header!.headerXml),
    }),
  )
  const file = await fixture(bytes, {
    texts: {
      read: () => documentTexts(file.controller).read(),
      write: (given) => documentTexts(file.controller).write(given),
    },
  })
  const { controller } = file
  const partsOf = async (bytes?: Uint8Array) => {
    const zip = await JSZip.loadAsync(bytes ?? (await file.serialize()).bytes)
    const names = Object.keys(zip.files).filter((name) =>
      /^word\/(doc|head|foot|comments\.).*xml$/.test(name),
    )
    return Object.fromEntries(
      await Promise.all(names.map(async (name) => [name, await zip.file(name)!.async('string')])),
    ) as Record<string, string>
  }
  const translate = async (replace: boolean, ask = askLoudly) => {
    const result = await translateOpenDocument(
      controller,
      'en',
      { lang: 'fr', terms: '', replace },
      { signal: new AbortController().signal, onProgress: () => {} },
      undefined,
      ask,
    )
    flushSync()
    return result
  }
  return { ...file, parts: partsOf, translate }
}
const words = (xml: string) => [...xml.matchAll(/<w:t\b[^>]*>([^<]*)/g)].map(([, text]) => text)
const all = (parts: Record<string, string>) => Object.values(parts).flatMap(words).join('|')

it('a copy opens translated and leaves the document as it was', async () => {
  const { controller, parts, translate } = await open()
  const before = await parts()
  const openNew = vi.fn()
  controller.fileCtxRef.current.host.openNew = openNew
  const { doc } = controller.editor.state
  const result = await translate(false)
  expect(result.failed).toEqual([])
  expect(controller.editor.state.doc).toBe(doc)
  await result.open!()
  const [copy] = openNew.mock.calls[0]! as [{ name: string; bytes: Uint8Array }]
  expect(copy.name).toMatch(/-fr\.docx$/)
  const after = await parts(copy.bytes)
  expect(all(after)).toBe(all(before).toUpperCase())
  expect(after['word/document.xml']).toMatch(/<w:b\/>.{0,80}<w:t[^>]*>THIS</)
  expect(await parts()).toEqual(before)
})

it('replace is one undo step, headers and notes included, and saves translated', async () => {
  const { controller, parts, translate } = await open()
  const before = await parts()
  const result = await translate(true)
  expect(result.open).toBeUndefined()
  expect(controller.editor.state.doc.textContent).toContain('READ THIS')
  const after = await parts()
  expect(all(after)).toBe(all(before).toUpperCase())
  expect(Object.keys(after)).toEqual(Object.keys(before))
  expect(controller.editor.commands.undo()).toBe(true)
  flushSync()
  expect(await parts()).toEqual(before)
  expect(controller.editor.can().undo()).toBe(false)
  expect(controller.editor.commands.redo()).toBe(true)
  flushSync()
  expect(all(await parts())).toBe(all(after))
})

it('a comment and a content control in a line are replaced with the text, one undo', async () => {
  const { controller, parts, translate } = await open(
    PLACES.comment!.bodyXml +
      '<w:p><w:r><w:t xml:space="preserve">Dear </w:t></w:r><w:sdt><w:sdtPr><w:id w:val="42"/><w:text/></w:sdtPr><w:sdtContent><w:r><w:t>guest</w:t></w:r></w:sdtContent></w:sdt></w:p>',
    PLACES.comment,
  )
  const before = await parts()
  expect(await translate(true)).toMatchObject({ failed: [], controls: false })
  const after = await parts()
  expect(words(after['word/comments.xml']!)).toEqual(['KEPT'])
  expect(after['word/comments.xml']).toContain('w:author="Ann"')
  expect(after['word/document.xml']).toMatch(
    /<w:id w:val="42"\/>.*<w:sdtContent>.*GUEST.*<\/w:sdt>/,
  )
  expect(controller.editor.commands.undo()).toBe(true)
  flushSync()
  expect(await parts()).toEqual(before)
})

it('replace writes nothing when the document changed meanwhile', async () => {
  const { controller, parts, translate } = await open()
  const typing = async (request: { text: string }) => {
    controller.editor.commands.insertContentAt(1, 'New ')
    return askLoudly(request)
  }
  await expect(translate(true, typing)).rejects.toBeInstanceOf(DocumentChangedError)
  expect(all(await parts())).toContain('New ')
  expect(all(await parts())).toContain('this')
})

it('the assistant reads every text and writes its translation, one undo with the run', async () => {
  const { controller, parts, call, undo } = await open()
  const before = await parts()
  const { texts } = JSON.parse((await call('get_document_context', { texts: 0 })).output) as {
    texts: { id: string; text: string }[]
  }
  expect(texts[0]!.text).toContain('Read')
  await call('apply_ops', {
    ops: [
      {
        op: 'writeTexts',
        texts: Object.fromEntries(texts.map(({ id, text }) => [id, text.toUpperCase()])),
        lang: 'fr',
      },
    ],
  })
  expect(all(await parts())).toBe(all(before).toUpperCase())
  await undo()
  flushSync()
  expect(await parts()).toEqual(before)
  expect(controller.editor.can().undo()).toBe(false)
})
