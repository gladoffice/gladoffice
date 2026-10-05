import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { produce } from 'immer'
import type { ArtboardDocument, CanvasElement, Fill, GroupElement, Page } from '../types'
import { createDocument, createPage, cloneElement } from '../utils/factory'
import { uid } from '../utils/id'
import { elementAabb, rectCenter, rotatePoint, unionRects, clamp } from '../utils/geometry'
import type { SnapLine } from '../utils/snapping'
import { resizePageContent } from '../utils/resize'
import { applyStyle, extractStyle, type CopiedStyle } from '../utils/style'
import { pageHeight } from '../utils/pages'

const HISTORY_LIMIT = 100

export type AlignOp = 'left' | 'centerH' | 'right' | 'top' | 'centerV' | 'bottom'
export type ReorderOp = 'front' | 'back' | 'forward' | 'backward'
export type PanelId = 'templates' | 'elements' | 'text' | 'uploads' | 'animate' | 'layers'

interface UpdateOpts {
  /** part of an ongoing gesture — no new history entry */
  transient?: boolean
  /** derived data sync (auto-height, natural aspect) — never makes history */
  noHistory?: boolean
}

export interface EditorStore {
  doc: ArtboardDocument
  pageIndex: number
  selection: string[]
  editingTextId: string | null
  croppingId: string | null
  zoom: number
  pan: { x: number; y: number }
  /** on-screen canvas viewport size (px), kept current by the viewport */
  viewportSize: { width: number; height: number }
  /** style captured by "Copy style", ready to paste */
  copiedStyle: CopiedStyle | null
  activePanel: PanelId | null
  snapLines: SnapLine[]
  past: ArtboardDocument[]
  future: ArtboardDocument[]
  /** unsaved changes flag for autosave */
  dirty: boolean
  inGesture: boolean

  // document lifecycle
  loadDoc: (doc: ArtboardDocument) => void
  newDoc: (width: number, height: number, name?: string) => void
  renameDoc: (name: string) => void
  resizeDoc: (width: number, height: number, scaleContent: boolean) => void
  markSaved: () => void

  // history
  undo: () => void
  redo: () => void
  beginGesture: () => void
  endGesture: () => void

  // selection
  select: (ids: string[], opts?: { additive?: boolean }) => void
  clearSelection: () => void
  selectAll: () => void

  // elements
  addElements: (els: CanvasElement[], opts?: { select?: boolean; pageIndex?: number }) => void
  updateElements: (
    ids: string[],
    patch: Partial<CanvasElement> | ((el: CanvasElement) => void),
    opts?: UpdateOpts,
  ) => void
  /** capture the first selected element's look */
  copyStyle: () => boolean
  /** apply the captured look to the selection */
  pasteStyle: () => boolean
  /** rewrite every color in the document in one undo step */
  mapDocument: (fn: (doc: ArtboardDocument) => void, opts?: UpdateOpts) => void
  /** insert pages (already sized for the document) after `afterIndex` */
  insertPages: (pages: Page[], afterIndex: number, opts?: { replaceIndex?: number }) => void
  /** swap the picture inside image elements (fills placeholders), re-centering the crop */
  setImageSource: (ids: string[], src: string, aspect: number) => void
  deleteElements: (ids: string[]) => void
  duplicateSelection: () => void
  reorderElements: (ids: string[], op: ReorderOp) => void
  groupSelection: () => void
  ungroupSelection: () => void
  alignSelection: (op: AlignOp) => void
  distributeSelection: (axis: 'h' | 'v') => void

  // clipboard
  copySelection: () => void
  cutSelection: () => void
  /** returns false when the internal clipboard is empty */
  paste: () => boolean

  // pages
  setPageIndex: (i: number) => void
  addPage: (afterIndex?: number) => void
  duplicatePage: (i: number) => void
  deletePage: (i: number) => void
  movePage: (from: number, to: number) => void
  setPageBackground: (fill: Fill, opts?: UpdateOpts) => void

  /** explicit top-level z-order (topmost last), for the layers panel */
  setElementOrder: (ids: string[]) => void

  // ui
  /** monotonically increasing fit-to-screen request; viewport reacts */
  fitRequest: number
  requestFit: () => void
  /** zoom about the viewport center; viewport reacts */
  zoomRequest: { factor: number; seq: number }
  requestZoom: (factor: number) => void
  setZoom: (zoom: number) => void
  setPan: (pan: { x: number; y: number }) => void
  setViewport: (zoom: number, pan: { x: number; y: number }) => void
  setViewportSize: (size: { width: number; height: number }) => void
  setActivePanel: (id: PanelId | null) => void
  setEditingText: (id: string | null) => void
  setCropping: (id: string | null) => void
  /** text edit session = one undo step; empty text deletes the element */
  startTextEdit: (id: string) => void
  stopTextEdit: () => void
  startCrop: (id: string) => void
  stopCrop: () => void
  setSnapLines: (lines: SnapLine[]) => void
}

/** Find an element by id anywhere in a page (including inside groups) */
export function findElement(page: Page, id: string): CanvasElement | undefined {
  const visit = (els: CanvasElement[]): CanvasElement | undefined => {
    for (const el of els) {
      if (el.id === id) return el
      if (el.type === 'group') {
        const hit = visit(el.children)
        if (hit) return hit
      }
    }
    return undefined
  }
  return visit(page.elements)
}

/** Find the array containing an element + its index (supports nesting) */
function findContainer(
  page: Page,
  id: string,
): { list: CanvasElement[]; index: number } | undefined {
  const visit = (list: CanvasElement[]): { list: CanvasElement[]; index: number } | undefined => {
    for (let i = 0; i < list.length; i++) {
      const el = list[i]
      if (el.id === id) return { list, index: i }
      if (el.type === 'group') {
        const hit = visit(el.children)
        if (hit) return hit
      }
    }
    return undefined
  }
  return visit(page.elements)
}

function allIds(page: Page): Set<string> {
  const ids = new Set<string>()
  const visit = (els: CanvasElement[]) => {
    for (const el of els) {
      ids.add(el.id)
      if (el.type === 'group') visit(el.children)
    }
  }
  visit(page.elements)
  return ids
}

// internal clipboard (module scope — survives doc switches, not reloads)
let clipboard: CanvasElement[] = []
let pasteCount = 0

export const useEditor = create<EditorStore>()((set, get) => {
  /** snapshot taken at gesture start; the pre-gesture doc is committed to
   * history in endGesture only if the gesture actually changed the document */
  let gestureStartDoc: ArtboardDocument | null = null

  /** Push current doc onto past (unless mid-gesture), clear future */
  const checkpoint = () => {
    const { doc, past, inGesture } = get()
    if (inGesture) return
    set({
      past: [...past.slice(-(HISTORY_LIMIT - 1)), doc],
      future: [],
    })
  }

  /** Mutate the document immutably via immer */
  const mutate = (fn: (doc: ArtboardDocument) => void, opts: UpdateOpts = {}) => {
    if (!opts.noHistory && !opts.transient) checkpoint()
    const next = produce(get().doc, (draft) => {
      fn(draft)
      if (!opts.noHistory) draft.updatedAt = Date.now()
    })
    // derived-data syncs (noHistory) shouldn't flip the unsaved indicator
    set({ doc: next, dirty: opts.noHistory ? get().dirty : true })
  }

  const currentPage = () => get().doc.pages[get().pageIndex]

  return {
    doc: createDocument({ width: 1080, height: 1080 }),
    pageIndex: 0,
    selection: [],
    editingTextId: null,
    croppingId: null,
    zoom: 1,
    pan: { x: 0, y: 0 },
    viewportSize: { width: 0, height: 0 },
    copiedStyle: null,
    activePanel: 'templates',
    snapLines: [],
    past: [],
    future: [],
    dirty: false,
    inGesture: false,

    loadDoc: (doc) => {
      gestureStartDoc = null
      set({
        doc,
        pageIndex: 0,
        selection: [],
        editingTextId: null,
        croppingId: null,
        past: [],
        future: [],
        dirty: false,
        snapLines: [],
        inGesture: false,
      })
    },

    newDoc: (width, height, name) => {
      get().loadDoc(createDocument({ width, height, name }))
    },

    renameDoc: (name) => mutate((d) => void (d.name = name)),

    resizeDoc: (width, height, scaleContent) =>
      mutate((d) => {
        const from = { width: d.width, height: d.height }
        d.width = width
        d.height = height
        if (!scaleContent) return
        // layout-aware: uniform scale + edge anchoring, never stretched
        for (const p of d.pages) resizePageContent(p, from, { width, height })
      }),

    markSaved: () => set({ dirty: false }),

    undo: () => {
      const { past, future, doc, pageIndex } = get()
      if (!past.length) return
      const prev = past[past.length - 1]
      const pi = clamp(pageIndex, 0, prev.pages.length - 1)
      const valid = allIds(prev.pages[pi])
      set({
        doc: prev,
        past: past.slice(0, -1),
        future: [doc, ...future].slice(0, HISTORY_LIMIT),
        pageIndex: pi,
        selection: get().selection.filter((id) => valid.has(id)),
        editingTextId: null,
        croppingId: null,
        dirty: true,
      })
    },

    redo: () => {
      const { past, future, doc, pageIndex } = get()
      if (!future.length) return
      const next = future[0]
      const pi = clamp(pageIndex, 0, next.pages.length - 1)
      const valid = allIds(next.pages[pi])
      set({
        doc: next,
        past: [...past, doc].slice(-HISTORY_LIMIT),
        future: future.slice(1),
        pageIndex: pi,
        selection: get().selection.filter((id) => valid.has(id)),
        editingTextId: null,
        croppingId: null,
        dirty: true,
      })
    },

    beginGesture: () => {
      if (get().inGesture) return
      // lazy: snapshot only; the history entry is committed in endGesture, and
      // only if the document actually changed during the gesture
      gestureStartDoc = get().doc
      set({ inGesture: true })
    },

    endGesture: () => {
      const start = gestureStartDoc
      gestureStartDoc = null
      // a no-op gesture (no mutation) must NOT create a phantom undo step,
      // wipe the redo stack, or flip the dirty flag
      if (start && get().doc !== start) {
        const { past } = get()
        set({
          past: [...past.slice(-(HISTORY_LIMIT - 1)), start],
          future: [],
          inGesture: false,
          snapLines: [],
          dirty: true,
        })
      } else {
        set({ inGesture: false, snapLines: [] })
      }
    },

    select: (ids, opts) => {
      const { selection } = get()
      if (opts?.additive) {
        const merged = new Set(selection)
        for (const id of ids) {
          if (merged.has(id)) merged.delete(id)
          else merged.add(id)
        }
        set({ selection: [...merged], editingTextId: null, croppingId: null })
      } else {
        set({ selection: ids, editingTextId: null, croppingId: null })
      }
    },

    clearSelection: () => set({ selection: [], editingTextId: null, croppingId: null }),

    selectAll: () => {
      const page = currentPage()
      set({ selection: page.elements.filter((e) => !e.locked && !e.hidden).map((e) => e.id) })
    },

    addElements: (els, opts) => {
      const pageIndex = opts?.pageIndex ?? get().pageIndex
      mutate((d) => {
        d.pages[pageIndex].elements.push(...(els as CanvasElement[]))
      })
      if (opts?.select !== false) set({ selection: els.map((e) => e.id) })
    },

    updateElements: (ids, patch, opts = {}) => {
      mutate((d) => {
        const page = d.pages[get().pageIndex]
        for (const id of ids) {
          const el = findElement(page, id)
          if (!el) continue
          if (typeof patch === 'function') patch(el)
          else Object.assign(el, patch)
        }
      }, opts)
    },

    copyStyle: () => {
      const el = get()
        .selection.map((id) => findElement(currentPage(), id))
        .find(Boolean)
      if (!el) return false
      set({ copiedStyle: extractStyle(el) })
      return true
    },

    pasteStyle: () => {
      const style = get().copiedStyle
      const { selection } = get()
      if (!style || !selection.length) return false
      get().updateElements(selection, (el) => {
        applyStyle(el, style)
      })
      return true
    },

    mapDocument: (fn, opts) => mutate(fn, opts),

    insertPages: (pages, afterIndex, opts = {}) => {
      if (!pages.length) return
      const at = afterIndex + 1
      mutate((d) => {
        d.pages.splice(at, 0, ...(pages as Page[]))
        if (opts.replaceIndex !== undefined) d.pages.splice(opts.replaceIndex, 1)
      })
      const first = opts.replaceIndex !== undefined && opts.replaceIndex < at ? at - 1 : at
      set({ pageIndex: first, selection: [], editingTextId: null, croppingId: null })
    },

    setImageSource: (ids, src, aspect) => {
      get().updateElements(ids, (el) => {
        if (el.type !== 'image') return
        el.generated = undefined
        el.src = src
        el.naturalAspect = aspect
        el.cropX = 0.5
        el.cropY = 0.5
        el.cropScale = 1
      })
    },

    deleteElements: (ids) => {
      if (!ids.length) return
      mutate((d) => {
        const page = d.pages[get().pageIndex]
        for (const id of ids) {
          const hit = findContainer(page, id)
          if (hit) hit.list.splice(hit.index, 1)
        }
      })
      const gone = new Set(ids)
      set({
        selection: get().selection.filter((id) => !gone.has(id)),
        editingTextId: null,
        croppingId: null,
      })
    },

    duplicateSelection: () => {
      const { selection } = get()
      const page = currentPage()
      const copies = selection
        .map((id) => findElement(page, id))
        .filter((e): e is CanvasElement => !!e)
        .map((e) => cloneElement(e, 16))
      if (!copies.length) return
      get().addElements(copies)
    },

    reorderElements: (ids, op) => {
      mutate((d) => {
        const page = d.pages[get().pageIndex]
        const sel = new Set(ids)
        // operate on top-level order; nested children keep their group order
        const list = page.elements
        const selected = list.filter((e) => sel.has(e.id))
        if (!selected.length) return
        const rest = list.filter((e) => !sel.has(e.id))
        if (op === 'front') {
          page.elements = [...rest, ...selected]
        } else if (op === 'back') {
          page.elements = [...selected, ...rest]
        } else if (op === 'forward') {
          for (let i = list.length - 2; i >= 0; i--) {
            if (sel.has(list[i].id) && !sel.has(list[i + 1].id)) {
              ;[list[i], list[i + 1]] = [list[i + 1], list[i]]
            }
          }
        } else {
          for (let i = 1; i < list.length; i++) {
            if (sel.has(list[i].id) && !sel.has(list[i - 1].id)) {
              ;[list[i], list[i - 1]] = [list[i - 1], list[i]]
            }
          }
        }
      })
    },

    groupSelection: () => {
      const { selection } = get()
      if (selection.length < 2) return
      const groupId = uid()
      mutate((d) => {
        const page = d.pages[get().pageIndex]
        const sel = new Set(selection)
        const members = page.elements.filter((e) => sel.has(e.id))
        if (members.length < 2) return
        const bbox = unionRects(members.map(elementAabb))
        const topIndex = page.elements.findIndex((e) => e.id === members[members.length - 1].id)
        const children = members.map((m) => ({ ...m, x: m.x - bbox.x, y: m.y - bbox.y }))
        const group: GroupElement = {
          id: groupId,
          type: 'group',
          x: bbox.x,
          y: bbox.y,
          width: bbox.width,
          height: bbox.height,
          rotation: 0,
          opacity: 1,
          children,
        }
        page.elements = page.elements.filter((e) => !sel.has(e.id))
        const insertAt = Math.min(topIndex - (members.length - 1), page.elements.length)
        page.elements.splice(Math.max(0, insertAt), 0, group)
      })
      set({ selection: [groupId] })
    },

    ungroupSelection: () => {
      const { selection } = get()
      const freed: string[] = []
      mutate((d) => {
        const page = d.pages[get().pageIndex]
        for (const id of selection) {
          const idx = page.elements.findIndex((e) => e.id === id)
          if (idx < 0) continue
          const el = page.elements[idx]
          if (el.type !== 'group') continue
          const gCenter = rectCenter(el)
          const children = el.children.map((c) => {
            const abs = { ...c, x: c.x + el.x, y: c.y + el.y }
            if (el.rotation) {
              const cCenter = rectCenter(abs)
              const moved = rotatePoint(cCenter, gCenter, el.rotation)
              abs.x += moved.x - cCenter.x
              abs.y += moved.y - cCenter.y
              abs.rotation = (abs.rotation + el.rotation) % 360
            }
            abs.opacity = abs.opacity * el.opacity
            return abs
          })
          page.elements.splice(idx, 1, ...children)
          freed.push(...children.map((c) => c.id))
        }
      })
      if (freed.length) set({ selection: freed })
    },

    alignSelection: (op) => {
      const { selection, doc } = get()
      if (!selection.length) return
      mutate((d) => {
        const page = d.pages[get().pageIndex]
        const els = selection
          .map((id) => {
            const hit = findContainer(page, id)
            // only top-level alignment (children move with groups)
            return hit && hit.list === page.elements ? hit.list[hit.index] : undefined
          })
          .filter((e): e is CanvasElement => !!e)
        if (!els.length) return
        // single element aligns to the page; multiple align to their bbox
        const ref =
          els.length === 1
            ? { x: 0, y: 0, width: doc.width, height: pageHeight(doc, page) }
            : unionRects(els.map(elementAabb))
        for (const el of els) {
          const box = elementAabb(el)
          let dx = 0
          let dy = 0
          if (op === 'left') dx = ref.x - box.x
          if (op === 'centerH') dx = ref.x + ref.width / 2 - (box.x + box.width / 2)
          if (op === 'right') dx = ref.x + ref.width - (box.x + box.width)
          if (op === 'top') dy = ref.y - box.y
          if (op === 'centerV') dy = ref.y + ref.height / 2 - (box.y + box.height / 2)
          if (op === 'bottom') dy = ref.y + ref.height - (box.y + box.height)
          el.x += dx
          el.y += dy
        }
      })
    },

    distributeSelection: (axis) => {
      const { selection } = get()
      if (selection.length < 3) return
      mutate((d) => {
        const page = d.pages[get().pageIndex]
        const sel = new Set(selection)
        const els = page.elements.filter((e) => sel.has(e.id))
        if (els.length < 3) return
        const boxes = els.map((el) => ({ el, box: elementAabb(el) }))
        const key = axis === 'h' ? 'x' : 'y'
        const size = axis === 'h' ? 'width' : 'height'
        boxes.sort((a, b) => a.box[key] - b.box[key])
        const first = boxes[0]
        const last = boxes[boxes.length - 1]
        const totalSize = boxes.reduce((s, b) => s + b.box[size], 0)
        const span = last.box[key] + last.box[size] - first.box[key]
        const gap = (span - totalSize) / (boxes.length - 1)
        let cursor = first.box[key] + first.box[size] + gap
        for (let i = 1; i < boxes.length - 1; i++) {
          const b = boxes[i]
          const delta = cursor - b.box[key]
          b.el[key === 'x' ? 'x' : 'y'] += delta
          cursor += b.box[size] + gap
        }
      })
    },

    copySelection: () => {
      const page = currentPage()
      clipboard = get()
        .selection.map((id) => findElement(page, id))
        .filter((e): e is CanvasElement => !!e)
        .map((e) => JSON.parse(JSON.stringify(e)))
      pasteCount = 0
    },

    cutSelection: () => {
      get().copySelection()
      get().deleteElements(get().selection)
    },

    paste: () => {
      if (!clipboard.length) return false
      pasteCount++
      const copies = clipboard.map((e) => cloneElement(e, 16 * pasteCount))
      get().addElements(copies)
      return true
    },

    setPageIndex: (i) => {
      const max = get().doc.pages.length - 1
      set({ pageIndex: clamp(i, 0, max), selection: [], editingTextId: null, croppingId: null })
    },

    addPage: (afterIndex) => {
      const at = (afterIndex ?? get().pageIndex) + 1
      const bg = currentPage().background
      const height = currentPage().height
      mutate((d) => {
        const page = createPage(typeof bg === 'string' ? bg : '#ffffff')
        // pages of a long web page stay long
        if (height !== undefined) page.height = height
        d.pages.splice(at, 0, page)
      })
      set({ pageIndex: at, selection: [] })
    },

    duplicatePage: (i) => {
      mutate((d) => {
        const src = d.pages[i]
        const copy: Page = JSON.parse(JSON.stringify(src))
        copy.id = uid()
        const reId = (els: CanvasElement[]) =>
          els.forEach((e) => {
            e.id = uid()
            if (e.type === 'group') reId(e.children)
          })
        reId(copy.elements)
        d.pages.splice(i + 1, 0, copy)
      })
      set({ pageIndex: i + 1, selection: [] })
    },

    deletePage: (i) => {
      if (get().doc.pages.length <= 1) return
      mutate((d) => {
        d.pages.splice(i, 1)
      })
      set({
        pageIndex: clamp(get().pageIndex, 0, get().doc.pages.length - 1),
        selection: [],
      })
    },

    movePage: (from, to) => {
      const n = get().doc.pages.length
      if (from === to || from < 0 || to < 0 || from >= n || to >= n) return
      mutate((d) => {
        const [pg] = d.pages.splice(from, 1)
        d.pages.splice(to, 0, pg)
      })
      set({ pageIndex: to })
    },

    setPageBackground: (fill, opts) =>
      mutate((d) => {
        d.pages[get().pageIndex].background = fill
      }, opts),

    setElementOrder: (ids) => {
      mutate((d) => {
        const page = d.pages[get().pageIndex]
        const byId = new Map(page.elements.map((e) => [e.id, e]))
        const next: CanvasElement[] = []
        for (const id of ids) {
          const el = byId.get(id)
          if (el) {
            next.push(el)
            byId.delete(id)
          }
        }
        // anything missing from ids keeps its place at the bottom
        page.elements = [...byId.values(), ...next]
      })
    },

    fitRequest: 0,
    requestFit: () => set({ fitRequest: get().fitRequest + 1 }),
    zoomRequest: { factor: 1, seq: 0 },
    requestZoom: (factor) => set({ zoomRequest: { factor, seq: get().zoomRequest.seq + 1 } }),
    setZoom: (zoom) => set({ zoom: clamp(zoom, 0.1, 5) }),
    setPan: (pan) => set({ pan }),
    setViewport: (zoom, pan) => set({ zoom: clamp(zoom, 0.1, 5), pan }),
    setViewportSize: (size) => set({ viewportSize: size }),
    setActivePanel: (id) => set({ activePanel: id }),
    setEditingText: (id) => set({ editingTextId: id }),
    setCropping: (id) => set({ croppingId: id }),

    startTextEdit: (id) => {
      get().beginGesture()
      set({ editingTextId: id, selection: [id], croppingId: null })
    },

    stopTextEdit: () => {
      const id = get().editingTextId
      if (!id) return
      set({ editingTextId: null })
      const el = findElement(currentPage(), id)
      get().endGesture()
      if (el && el.type === 'text' && !el.text.trim()) {
        get().deleteElements([id])
      }
    },

    startCrop: (id) => {
      get().beginGesture()
      set({ croppingId: id, selection: [id], editingTextId: null })
    },

    stopCrop: () => {
      if (!get().croppingId) return
      set({ croppingId: null })
      get().endGesture()
    },
    setSnapLines: (lines) => set({ snapLines: lines }),
  }
})

/** Convenience selectors */
export const useCurrentPage = () => useEditor((s) => s.doc.pages[s.pageIndex])
export const useSelectedElements = () =>
  useEditor(
    useShallow((s) => {
      const page = s.doc.pages[s.pageIndex]
      return s.selection.map((id) => findElement(page, id)).filter((e): e is CanvasElement => !!e)
    }),
  )
