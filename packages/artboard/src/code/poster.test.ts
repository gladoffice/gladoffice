// SPDX-License-Identifier: Apache-2.0
// A code element's poster (docs/spec/code-layer.md, 5)
import { beforeEach, describe, expect, it } from 'vitest'
import { editor } from '../store/editorStore.svelte'
import type { CodeElement } from '../types'
import { createDocument } from '../utils/factory'
import { codeSrc, createCode } from './model'
import { drawPoster, isPosterStale, posterKey } from './poster'

const DIGEST = 'a'.repeat(64)
const POSTER = 'data:image/webp;base64,AAAA'
const bitmap = () => ({ width: 2, height: 2, close() {} }) as unknown as ImageBitmap
const OLD_POSTER = 'data:image/webp;base64,BBBB'
/** a capture that ends when released, counting the times it was asked */
const held = () => {
  let release!: () => void
  const h = {
    asked: 0,
    capture: () => {
      h.asked++
      return new Promise<ImageBitmap>((r) => (release = () => r(bitmap())))
    },
    release: () => release(),
  }
  return h
}
const current = () => editor.doc.pages[0]!.elements[0] as CodeElement

beforeEach(() => {
  const doc = createDocument({ width: 1280, height: 720 })
  doc.pages[0]!.elements = [{ ...createCode({ width: 400, height: 300 }), id: 'c' }]
  editor.loadDoc(doc)
})

describe('the code poster', () => {
  it('the poster key follows the script, runtime, params, poster time and size', () => {
    const el = current()
    const key = posterKey(el, DIGEST)
    expect(posterKey({ ...el, width: 400.2 }, DIGEST)).toBe(key)
    for (const other of [
      posterKey(el, 'b'.repeat(64)),
      posterKey({ ...el, runtime: 'webgl2' }, DIGEST),
      posterKey({ ...el, params: { speed: 2 } }, DIGEST),
      posterKey({ ...el, posterTime: 1 }, DIGEST),
      posterKey({ ...el, height: 310 }, DIGEST),
      // a pasted copy: another id, another seed
      posterKey({ ...el, id: 'copy' }, DIGEST),
    ])
      expect(other).not.toBe(key)
    expect(isPosterStale(el, DIGEST)).toBe(true)
    expect(isPosterStale({ ...el, poster: POSTER, posterOf: key }, DIGEST)).toBe(false)
  })

  it('a missing or stale poster is drawn without an undo step', async () => {
    const asked: number[] = []
    editor.updateElements(['c'], (e) => void ((e as CodeElement).posterTime = 2))
    const past = editor.past.length
    await drawPoster(
      current(),
      DIGEST,
      async (t) => (asked.push(t), bitmap()),
      async () => POSTER,
    )
    expect(asked).toEqual([2])
    expect(current().poster).toBe(POSTER)
    expect(current().posterOf).toBe(posterKey(current(), DIGEST))
    expect(editor.past).toHaveLength(past)
    // an unsaved change, saved as a new revision
    expect(editor.dirty).toBe(true)
    // an undo of the edit before keeps a poster that fits the state it returns to
    editor.updateElements(['c'], { x: 50 })
    editor.undo()
    expect(current().poster).toBe(POSTER)
    editor.undo()
    expect(current().poster).toBeUndefined()
  })

  it('a capture that ends after another document came in is dropped', async () => {
    const el = current()
    await drawPoster(
      el,
      DIGEST,
      async () => {
        const doc = createDocument({ width: 1280, height: 720 })
        doc.pages[0]!.elements = [{ ...el }]
        editor.loadDoc(doc)
        return bitmap()
      },
      async () => POSTER,
    )
    expect(current().poster).toBeUndefined()
    expect(editor.dirty).toBe(false)
  })

  it('a new document draws its poster while the last one is still capturing', async () => {
    const el = current()
    const [oldCapture, newCapture] = [held(), held()]
    const first = drawPoster(el, DIGEST, oldCapture.capture, async () => OLD_POSTER)
    const doc = createDocument({ width: 1280, height: 720 })
    doc.pages[0]!.elements = [{ ...el }]
    editor.loadDoc(doc)
    const second = drawPoster(current(), DIGEST, newCapture.capture, async () => POSTER)
    oldCapture.release()
    await first
    const extra = held()
    void drawPoster(current(), DIGEST, extra.capture, async () => POSTER)
    newCapture.release()
    await second
    expect(extra.asked).toBe(0)
    expect(current().poster).toBe(POSTER)
  })

  it('a capture under way is not repeated after an undo', async () => {
    editor.updateElements(['c'], { x: 50 })
    const first = held()
    const drawn = drawPoster(current(), DIGEST, first.capture, async () => POSTER)
    editor.undo()
    const again = held()
    void drawPoster(current(), DIGEST, again.capture, async () => POSTER)
    first.release()
    await drawn
    expect(again.asked).toBe(0)
    expect(current().poster).toBe(POSTER)
  })

  it('two elements of one document both get their posters', async () => {
    editor.mapDocument(
      (d) =>
        void d.pages[0]!.elements.push({ ...createCode({ width: 200, height: 100 }), id: 'd' }),
      { noHistory: true },
    )
    const code = (id: string) =>
      editor.doc.pages[0]!.elements.find((e) => e.id === id) as CodeElement
    const [c, d] = [held(), held()]
    const drawC = drawPoster(code('c'), DIGEST, c.capture, async () => POSTER)
    const drawD = drawPoster(code('d'), DIGEST, d.capture, async () => OLD_POSTER)
    c.release()
    await drawC
    d.release()
    await drawD
    expect(code('c').poster).toBe(POSTER)
    expect(code('d').poster).toBe(OLD_POSTER)
  })

  it('a capture for an element changed meanwhile is dropped', async () => {
    const el = current()
    await drawPoster(
      el,
      DIGEST,
      async () => {
        editor.updateElements(['c'], (e) => void ((e as CodeElement).src = codeSrc('// new')))
        return bitmap()
      },
      async () => POSTER,
    )
    expect(current().poster).toBeUndefined()
    await drawPoster(
      current(),
      DIGEST,
      async () => {
        editor.updateElements(['c'], (e) => void ((e as CodeElement).posterTime = 3))
        return bitmap()
      },
      async () => POSTER,
    )
    expect(current().poster).toBeUndefined()
  })
})
