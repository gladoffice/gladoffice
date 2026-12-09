// SPDX-License-Identifier: Apache-2.0
// The subtitle file is named as Save As names the document (docs/spec/shell.md, Exports are
// named as Save As names the document).
import { expect, it } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createText } from '../../utils/factory'
import { subtitleFile } from './captions-io'

it('the subtitle file is named as Save As names the document', () => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'video' as const }
  doc.name = editor.untitledName
  doc.pages[0]!.elements = [createText({ text: 'Smoke text one', fontSize: 60 })]
  editor.fileStem = undefined
  editor.loadDoc(doc)
  expect(subtitleFile('srt').name).toBe('Smoke text one.srt')
  editor.fileStem = 'Launch film'
  expect(subtitleFile('vtt').name).toBe('Launch film.vtt')
})
