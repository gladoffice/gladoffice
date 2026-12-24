// SPDX-License-Identifier: Apache-2.0
import { agentGateContract } from '../../../platform/tests/agent-gate-contract'
import type { PictureHit, TemplateLibrary } from '../components/config'
import { setFontEmbedSetting } from '../fonts/embedding'
import { designEdits } from '../store/edit-stamp'
import { editor } from '../store/editorStore.svelte'
import type { ArtboardDocument } from '../types'
import { createDocument, createImage, createPage, createText } from '../utils/factory'
import { createArtboardAgentSurface } from './surface'

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const coins: PictureHit = {
  name: 'coins.jpg',
  subject: 'business/finance',
  styles: ['flat-illustration'],
  aspect: 1.5,
  textSide: 'none',
  thumb: true,
}
// a library picture that takes its time
const templates: TemplateLibrary = {
  index: [],
  loadCategory: async () => [],
  load: () => Promise.reject(new Error('no templates')),
  pictures: {
    choose: async () => [],
    candidates: async () => [coins],
    url: () => PNG,
    search: () => new Promise((resolve) => setTimeout(resolve, 15, [coins])),
  },
}

for (const kind of [undefined, 'deck', 'site', 'video'] as ArtboardDocument['kind'][])
  agentGateContract(`Artboard, ${kind ?? 'design'}`, () => {
    const doc = createDocument({ name: 'Gate', width: 1920, height: 1080 })
    if (kind) doc.kind = kind
    const mine = createText({ text: 'Mine', width: 400, color: '#111111' })
    const ai = { ...createText({ text: 'AI', width: 400, color: '#111111' }), id: 'ai', y: 300 }
    const photo = { ...createImage({ src: '', width: 600, height: 400 }), id: 'photo', y: 600 }
    doc.pages[0]!.elements = [mine, ai, photo]
    editor.loadDoc(doc)
    let shell = 0
    const edits = designEdits(editor, { onEdit: (rev) => (shell = rev), onDirty() {} })
    const surface = createArtboardAgentSurface({ templates, edits })
    let n = 0
    return {
      surface,
      shell() {
        edits()
        return shell
      },
      takeBack: () => editor.undo(),
      late: {
        'late template part': () =>
          editor.amendFrom(editor.doc, (d) => void (d.pages[0]!.elements[2]!.y += 1)),
      },
      person(n) {
        editor.mapDocument((d) => {
          const first = d.pages[0]!.elements[0]!
          if (first.type === 'text') first.text = `typed ${n}`
        })
        return `typed ${n}`
      },
      kept: () => JSON.stringify(editor.doc.pages).includes('"typed 1"'),
      others: {
        'the fonts a save embeds, of a design already unsaved': () => {
          setFontEmbedSetting(editor, {
            embed: ++n % 2 === 1,
            scope: 'characters',
            families: null,
          })
          return '/fonts'
        },
        'an element moved': () => {
          editor.mapDocument((d) => void (d.pages[0]!.elements[1]!.x += 7))
          return '/pages/0'
        },
        'an empty page': () => {
          editor.mapDocument((d) => void d.pages.push(createPage()))
          return `/pages/${editor.doc.pages.length - 1}`
        },
        'a page taken out': () => {
          editor.mapDocument((d) => void d.pages.pop())
          return `/pages/${editor.doc.pages.length} (`
        },
      },
      content: () => JSON.stringify(editor.doc.pages),
      edit: (n) => ({
        name: 'design_apply',
        input: { ops: [{ op: 'setText', id: 'ai', text: `AI ${n}` }] },
      }),
      slow: { name: 'picture_replace', input: { id: 'photo', name: 'coins.jpg' } },
      fails: () => ({
        name: 'design_apply',
        input: {
          ops: [
            { op: 'setText', id: 'ai', text: 'x' },
            { op: 'setText', id: 'none', text: 'x' },
          ],
        },
      }),
      read: { name: 'design_read', input: {} },
      idle: {
        selection: () => editor.select(['ai']),
        zoom: () => editor.zoomTo(0.5),
        'a layout of its own': () => editor.mapDocument(() => {}, { noHistory: true }),
        save: () => void (editor.dirty = false),
      },
      dispose: () => surface.dispose(),
    }
  })
