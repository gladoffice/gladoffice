// SPDX-License-Identifier: Apache-2.0
// A video template's library music joins the step that applied the template, whatever
// happens while it renders (docs/spec/video.md, 1, Templates with sound and captions).
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ArtboardDocument, AudioClip, Template } from '../../types'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createPage, createText } from '../../utils/factory'
import { takeTemplate } from '../../utils/take-template'
import { templateApplied, templateMusicFor } from '../../utils/template-sound'
import { addTemplateMusic } from './template-music'

// the renderer, held until a test lets it finish
const pending = new Map<string, () => void>()
const render = (piece: string) =>
  new Promise<{ src: string; name: string; duration: number }>((resolve) =>
    pending.set(piece, () =>
      resolve({ src: `data:audio/mpeg;base64,${btoa(piece)}`, name: piece, duration: 4000 }),
    ),
  )
const finish = async (piece: string) => {
  await vi.waitFor(() => expect([...pending.keys()], piece).toContain(piece))
  pending.get(piece)!()
  pending.delete(piece)
  // the clip joins on the next turns
  await new Promise((r) => setTimeout(r, 0))
  await new Promise((r) => setTimeout(r, 0))
}

const reel = (id: string, piece: string): Template =>
  ({
    id,
    name: id,
    category: 'mobile-video',
    tags: [],
    width: 1080,
    height: 1920,
    palette: [],
    pages: [{ ...createPage(), elements: [createText({ text: id })] }],
    audio: [
      { id: 'm', track: 'music', src: '', piece, name: piece, start: 0, duration: 4000 },
    ] satisfies AudioClip[],
  }) as Template

/** a template taken whole as the Templates panel takes it; its music on its way */
function apply(template: Template): Promise<void> {
  const music = templateMusicFor(editor.doc, template)
  editor.mapDocument((d) => takeTemplate(d, template, editor.untitledName))
  return addTemplateMusic(music, { token: templateApplied(), base: editor.doc }, render)
}

const pieces = (doc: ArtboardDocument) => (doc.audio ?? []).map((c) => c.piece)

beforeEach(() => {
  pending.clear()
  const doc = createDocument({ width: 1080, height: 1920 })
  doc.kind = 'video'
  editor.loadDoc(doc)
  editor.dirty = false
})

describe("a video template's library music", () => {
  it('joins the step that applied the template, and one undo takes both away', async () => {
    const done = apply(reel('a', 'jingle-a'))
    await finish('jingle-a')
    await done
    expect(pieces(editor.doc)).toEqual(['jingle-a'])
    expect(editor.dirty).toBe(true)
    editor.undo()
    expect(pieces(editor.doc)).toEqual([])
    editor.redo()
    expect(pieces(editor.doc)).toEqual(['jingle-a'])
  })

  it('an edit undone before the music arrives keeps the music, and so does its redo', async () => {
    const done = apply(reel('a', 'jingle-a'))
    editor.mapDocument((d) => void (d.name = 'Edited'))
    editor.undo()
    await finish('jingle-a')
    await done
    expect(pieces(editor.doc)).toEqual(['jingle-a'])
    editor.redo()
    expect(editor.doc.name).toBe('Edited')
    expect(pieces(editor.doc)).toEqual(['jingle-a'])
    // the step before the template has none
    editor.undo()
    editor.undo()
    expect(pieces(editor.doc)).toEqual([])
  })

  it('an apply undone before the music arrives gets none', async () => {
    const done = apply(reel('a', 'jingle-a'))
    editor.undo()
    await finish('jingle-a')
    await done
    expect(pieces(editor.doc)).toEqual([])
    editor.redo()
    expect(pieces(editor.doc)).toEqual([])
  })

  it("a second template applied before the first one's music arrives keeps only its own", async () => {
    const first = apply(reel('a', 'jingle-a'))
    const second = apply(reel('b', 'jingle-b'))
    await finish('jingle-a')
    await finish('jingle-b')
    await Promise.all([first, second])
    expect(pieces(editor.doc)).toEqual(['jingle-b'])
  })

  it("a template's sound file joins the apply with its bytes, fetched without the music library", async () => {
    const url = 'https://tmpl0.test/img/reel.mp3'
    const bytes = new Uint8Array([0x49, 0x44, 0x33, 4])
    const fetchFile = vi.fn(async () => new Response(bytes))
    vi.stubGlobal('fetch', fetchFile)
    try {
      const template = reel('a', 'unused')
      template.audio = [{ id: 's', track: 'music', src: url, name: 'Score', start: 0, duration: 4000 }]
      const music = templateMusicFor(editor.doc, template)
      editor.mapDocument((d) => takeTemplate(d, template, editor.untitledName))
      // no piece renderer: a piece would fail the test
      await addTemplateMusic(music, { token: templateApplied(), base: editor.doc }, () =>
        Promise.reject(new Error('the music library was asked')),
      )
      expect(fetchFile).toHaveBeenCalledWith(url)
      expect(editor.doc.audio?.map((c) => c.src)).toEqual(['data:audio/mpeg;base64,SUQzBA=='])
      editor.undo()
      expect(editor.doc.audio ?? []).toEqual([])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('joins after a sync without an undo step replaced the applied state', async () => {
    const done = apply(reel('a', 'jingle-a'))
    // text measured after the first draw: a new state, no undo step
    editor.mapDocument((d) => void (d.name = 'Measured'), { noHistory: true })
    await finish('jingle-a')
    await done
    expect(pieces(editor.doc)).toEqual(['jingle-a'])
    expect(editor.doc.name).toBe('Measured')
    editor.undo()
    expect(pieces(editor.doc)).toEqual([])
  })
})
