// SPDX-License-Identifier: Apache-2.0
// Random edits played against a plain model of the history: whole documents as text, one list to
// go back, one to go forward (docs/spec/editors/design.md, Steps and sessions).
import { expect, it } from 'vitest'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { styleText } from '../components/toolbar/textStyle'
import { createDocument, createShape, createText } from '../utils/factory'
import { editor, findElement } from './editorStore.svelte'

const now = () => serializeDoc(editor.documentNow)

/** what is open: a drag of the box, or a text session with its own steps */
interface Open {
  kind: 'drag' | 'text'
  start: string
  undo: string[]
  redo: string[]
  joins: boolean
}

function play(seed: number) {
  let state = seed
  const random = (n: number) => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff
    return (state >>> 8) % n
  }
  const doc = createDocument({ width: 1000, height: 800 })
  doc.kind = 'deck'
  const [page] = doc.pages
  doc.pages = [0, 1].map((k) => ({
    ...page!,
    id: `page${k}`,
    elements: [createText({ id: `text${k}`, text: 'Hello' }), createShape({ id: `box${k}` })],
  }))
  editor.loadDoc(doc)

  let past: string[] = []
  let future: string[] = []
  let open: Open | null = null
  const log: string[] = []
  const push = (before: string) => {
    past.push(before)
    future = []
  }
  /** the open changes become a step; what is open goes on from `from` */
  const split = (from: string) => {
    if (!open) return
    if (open.start !== from) push(open.start)
    open = { ...open, start: from, undo: [], redo: [], joins: false }
  }
  const idOf = (type: string) => editor.page.elements.find((el) => el.type === type)?.id ?? 'none'
  const boxId = () => idOf('shape')
  const textId = () => idOf('text')
  const has = (id: string) => !!findElement(editor.page, id)
  const anyPage = () => random(editor.doc.pages.length)
  let count = 0
  const move = () => editor.updateElements([boxId()], { x: ++count }, { transient: true })
  /** `edit` is a step of its own beside whatever is open */
  const beside = (edit: () => void) => {
    const before = now()
    edit()
    const after = now()
    if (after === before) return
    split(before)
    push(before)
    if (open) open.start = after
  }
  const end = () => {
    if (!open) return
    if (open.kind === 'drag') editor.endGesture()
    else editor.stopTextEdit()
    split(now())
    open = null
  }
  /** the document once the open text session ends: an emptied box goes */
  const ended = () => {
    const { doc, editingTextId: id } = editor
    const box = id && findElement(editor.page, id)
    if (!box || box.type !== 'text' || box.text.trim()) return now()
    const pages = doc.pages.map((p) => ({ ...p, elements: p.elements.filter((e) => e !== box) }))
    return serializeDoc({ ...doc, pages })
  }
  /** a page command ends the text session, then is a step of its own */
  const pageCommand = (command: () => void) => {
    if (open?.kind === 'drag') return
    const [was, before] = [now(), ended()]
    command()
    if (now() === was) return
    split(before)
    open = null
    push(before)
  }
  /** a change of the text being typed */
  const inText = (edit: () => void, typed: boolean) => {
    const before = now()
    edit()
    if (now() === before || !open) return
    if (!typed || !open.joins) open.undo.push(before)
    open.redo = []
    open.joins = typed
  }

  const actions: Record<string, () => void> = {
    type() {
      if (open?.kind === 'drag' || !has(textId())) return
      if (!open) {
        open = { kind: 'text', start: now(), undo: [], redo: [], joins: false }
        editor.startTextEdit(textId())
      }
      const words = random(6) ? `Hello ${++count}` : ''
      inText(() => editor.setEditedText(textId(), [{ runs: [{ text: words }] }]), true)
    },
    format() {
      if (open?.kind === 'drag' || !has(textId())) return
      const bold = () => styleText([textId()], { fontWeight: 100 * (1 + random(9)) })
      if (open) inText(bold, false)
      else beside(bold)
    },
    slider() {
      if (open?.kind === 'drag' || !has(textId())) return
      const drag = () => {
        editor.beginGesture()
        for (let k = 0; k < 3; k++)
          styleText([textId()], { letterSpacing: ++count % 50 }, { transient: true })
        editor.endGesture()
      }
      if (open) inText(drag, false)
      else beside(drag)
    },
    swatch: () => {
      if (open?.kind !== 'drag')
        beside(() => editor.setPageBackground(`#${100 + random(800)}`, { transient: true }))
    },
    moveBeside() {
      if (open?.kind === 'drag') return
      beside(() => {
        editor.beginGesture()
        move()
        move()
        editor.endGesture()
      })
    },
    dragStart() {
      if (open) return
      open = { kind: 'drag', start: now(), undo: [], redo: [], joins: false }
      editor.beginGesture()
      move()
    },
    drag: () => open?.kind === 'drag' && move(),
    ai: () =>
      beside(() =>
        editor.apart(() =>
          editor.mapDocument((d) => void (d.pages[anyPage()]!.notes = `note ${++count}`)),
        ),
      ),
    aiRemove() {
      if (editor.doc.pages.length < 2) return
      const at = anyPage()
      const shown = editor.page.id
      const gone = at === editor.pageIndex
      beside(() => editor.apart(() => editor.mapDocument((d) => void d.pages.splice(at, 1))))
      if (!gone) expect(editor.page.id).toBe(shown)
      else if (open?.kind === 'text') open = null
    },
    deletePage: () => pageCommand(() => editor.deletePage(anyPage())),
    movePage: () => pageCommand(() => editor.movePage(anyPage(), anyPage())),
    duplicatePage: () => pageCommand(() => editor.duplicatePage(anyPage())),
    blur: end,
    page() {
      if (open?.kind === 'drag') return
      editor.setPageIndex(anyPage())
      split(now())
      open = null
    },
    undo() {
      const before = now()
      editor.undo()
      if (open?.undo.length) {
        open.redo.push(before)
        open.undo.pop()
        open.joins = false
        return
      }
      split(before)
      if (!past.length) return
      future.unshift(before)
      past.pop()
      open = open?.kind === 'drag' ? { ...open, start: now() } : null
    },
    redo() {
      const before = now()
      editor.redo()
      if (open?.redo.length) {
        open.undo.push(before)
        open.redo.pop()
        open.joins = false
        return
      }
      if (!future.length || (open && open.start !== before)) return
      past.push(before)
      future.shift()
      open = open?.kind === 'drag' ? { ...open, start: now() } : null
    },
    save() {
      const { doc, editingTextId, past: steps } = editor
      expect(now()).toBe(serializeDoc(doc))
      editor.markSaved()
      expect(editor.doc === doc && editor.past === steps).toBe(true)
      expect(editor.editingTextId).toBe(editingTextId)
    },
    reopen() {
      if (random(4) || open) return
      const saved = now()
      editor.loadDoc(parseGladOfficeFile(saved))
      expect(now()).toBe(saved)
      past = []
      future = []
    },
  }
  const names = Object.keys(actions)

  /** where Undo and Redo lead, by the model */
  const target = (name: string) => {
    if (name === 'undo')
      return open?.undo.at(-1) ?? (open && open.start !== now() ? open.start : past.at(-1))
    return open?.redo.at(-1) ?? (open && open.start !== now() ? undefined : future[0])
  }
  for (let k = 0; k < 70; k++) {
    const name = names[random(names.length)]!
    log.push(name)
    const where = `seed ${seed}: ${log.join(' ')}`
    const history = name === 'undo' || name === 'redo'
    const expected = history ? (target(name) ?? now()) : null
    actions[name]!()
    if (expected !== null) expect(now(), where).toBe(expected)
    expect(editor.page, where).toBeDefined()
    expect(editor.past.length, where).toBe(past.length)
    expect(editor.future.length, where).toBe(future.length)
    expect(editor.editingTextId !== null, where).toBe((open as Open | null)?.kind === 'text')
  }
  end()
  const last = now()
  const states = [...past]
  while (editor.past.length) {
    editor.undo()
    expect(now(), `seed ${seed}: back`).toBe(states.pop())
  }
  while (editor.future.length > future.length) editor.redo()
  expect(now(), `seed ${seed}: forward`).toBe(last)
}

it('random edits, sessions, drags, AI edits and saves: every undo gives back the document before', () => {
  for (let seed = 1; seed <= 60; seed++) play(seed)
})
