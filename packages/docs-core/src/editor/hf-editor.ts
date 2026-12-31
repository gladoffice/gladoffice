// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Rich header/footer editing: a nested TipTap editor (textbox sub-editor
 * schema + tab stops) hosts the part's text paragraphs, so ribbon formatting
 * routes into it like a shape's text. PAGE / NUMPAGES field sentinels become
 * atom nodes showing the live number. Box paragraphs keep their source box;
 * layout-table rows stay display-only.
 */
import { Editor, Extension, Node } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import {
  drawingRunImage,
  isAnchorRun,
  PAGE_MARK,
  TOTAL_PAGES_MARK,
  type HeaderFooter,
  type HfParagraph,
  type Run,
} from '@gladoffice/docx-engine'
import { dropActiveSubEditor, notifySubEditorState, setActiveSubEditor } from './active-editor'
import { inlineToRuns, runsToInline, type PmNode } from './convert'
import { ptabAlignment } from './decoration-extensions/tab-stops'
import { TextboxParagraph, textboxSubExtensions } from './extensions'
import { RunPictureExtension } from './extensions/run-picture-plugin'
import { hfParasOf, hfPictureSize } from './hf-text'
import { withHtmlInertAttributes } from './html-inert'
import { namePastedMissing } from './paste-source'
import { besideSelection, insertInline } from './place'
import { isComposing } from '@gladoffice/ui/composing'

export type HfFieldKind = 'PAGE' | 'NUMPAGES'

interface HfFieldNumbers {
  page: string
  total: string
}

/** PAGE / NUMPAGES field: one atom per sentinel; the number is drawn from a decoration attribute */
const HfFieldNode = Node.create({
  name: 'hfField',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  marks: '_',
  addAttributes() {
    return { kind: { default: 'PAGE' as HfFieldKind } }
  },
  parseHTML() {
    return [
      {
        tag: 'span[data-hf-field]',
        getAttrs: (el) => ({ kind: (el as HTMLElement).getAttribute('data-hf-field') }),
      },
    ]
  },
  renderHTML({ node }) {
    return [
      'span',
      { class: 'hf-field', 'data-hf-field': node.attrs.kind as string, contenteditable: 'false' },
    ]
  },
})

const hfFieldNumbersKey = new PluginKey<HfFieldNumbers>('hfFieldNumbers')

/** live page / total numbers on the field atoms (set per mount through a transaction meta) */
const HfFieldNumbersExtension = Extension.create({
  name: 'hfFieldNumbers',
  addProseMirrorPlugins() {
    return [
      new Plugin<HfFieldNumbers>({
        key: hfFieldNumbersKey,
        state: {
          init: () => ({ page: '1', total: '1' }),
          apply: (tr, prev) =>
            (tr.getMeta(hfFieldNumbersKey) as HfFieldNumbers | undefined) ?? prev,
        },
        props: {
          decorations(state) {
            const nums = hfFieldNumbersKey.getState(state)!
            const decos: Decoration[] = []
            state.doc.descendants((node, pos) => {
              if (node.type.name !== 'hfField') return
              const num = node.attrs.kind === 'NUMPAGES' ? nums.total : nums.page
              decos.push(Decoration.node(pos, pos + node.nodeSize, { 'data-hf-num': num }))
            })
            return DecorationSet.create(state.doc, decos)
          },
        },
      }),
    ]
  },
})

/** paragraph attrs carried both ways between HfParagraph and the editor node */
const HF_PARA_KEYS = [
  'styleId',
  'align',
  'lineSpacing',
  'lineRule',
  'lineRawTwips',
  'snapToGrid',
  'indentLeft',
  'indentRight',
  'indentFirstLine',
  'spaceBefore',
  'spaceAfter',
  'spaceBeforeAuto',
  'spaceAfterAuto',
  'shadingFill',
  'shadingDisplay',
  'shadingClear',
  'borders',
  'bidi',
] as const

const HfParagraphNode = TextboxParagraph.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      bidi: { default: null as boolean | null },
      tabStops: { default: null as string | null },
      /** index of the source HfParagraph (its unmodeled fields survive the round trip) */
      hfIndex: { default: null as number | null, rendered: false },
    }
  },
  renderHTML(props) {
    const spec = this.parent?.(props) as [string, Record<string, string>, ...unknown[]]
    const attrs = spec[1]
    if (props.node.attrs.tabStops) attrs['data-tab-stops'] = String(props.node.attrs.tabStops)
    if (props.node.attrs.bidi) attrs.dir = 'rtl'
    return spec
  },
})

export const hfSubExtensions = withHtmlInertAttributes([
  ...textboxSubExtensions.filter((ext) => ext.name !== 'docParagraph'),
  RunPictureExtension,
  HfParagraphNode,
  HfFieldNode,
  HfFieldNumbersExtension,
])

/**
 * Flow paragraphs and text box paragraphs with a source in the original part. A picture
 * line set_header_footer added edits here too: its picture is an inline atom.
 */
export function hfEditablePara(para: HfParagraph): boolean {
  if (para.locked) return false
  return !para.cells && (para.txbxIndex !== undefined || (!para.box && !para.boxAnchored))
}

function fieldSplit(nodes: PmNode[]): PmNode[] {
  const out: PmNode[] = []
  for (const node of nodes) {
    if (node.type !== 'text' || !node.text) {
      out.push(node)
      continue
    }
    const marks = node.marks ? { marks: node.marks } : {}
    for (const seg of node.text.split(new RegExp(`([${PAGE_MARK}${TOTAL_PAGES_MARK}])`))) {
      if (seg === PAGE_MARK) out.push({ type: 'hfField', attrs: { kind: 'PAGE' }, ...marks })
      else if (seg === TOTAL_PAGES_MARK)
        out.push({ type: 'hfField', attrs: { kind: 'NUMPAGES' }, ...marks })
      else if (seg) out.push({ type: 'text', text: seg, ...marks })
    }
  }
  return out
}

function fieldJoin(nodes: PmNode[]): PmNode[] {
  return nodes.map((node) =>
    node.type === 'hfField'
      ? {
          type: 'text',
          text: node.attrs?.kind === 'NUMPAGES' ? TOTAL_PAGES_MARK : PAGE_MARK,
          ...(node.marks ? { marks: node.marks } : {}),
        }
      : node,
  )
}

export function hfDocJson(value: HeaderFooter): PmNode {
  const paras = hfParasOf(value)
  const content: PmNode[] = []
  paras.forEach((para, i) => {
    if (!hfEditablePara(para)) return
    const attrs: Record<string, unknown> = { hfIndex: i }
    for (const key of HF_PARA_KEYS) {
      const v = (para as unknown as Record<string, unknown>)[key]
      if (v !== undefined && v !== null) attrs[key] = v
    }
    if (para.tabStops?.length) attrs.tabStops = JSON.stringify(para.tabStops)
    // a floating picture's wrap and place are read from its drawing, as a body run picture's
    const anchors = (para.anchors ?? []).map((r) => ({
      ...r,
      image: { ...r.image, ...drawingRunImage(r.image!.xml, r.image!.dataUrl) },
    }))
    content.push({
      type: 'docParagraph',
      attrs,
      content: fieldSplit(runsToInline([...anchors, ...para.runs])),
    })
  })
  if (content.length === 0) content.push({ type: 'docParagraph', attrs: { hfIndex: null } })
  return { type: 'doc', content }
}

function paraFromNode(node: PmNode, template: HfParagraph): HfParagraph {
  const runs = inlineToRuns(fieldJoin(node.content ?? []))
  const anchor = (r: Run) => template.txbxIndex === undefined && isAnchorRun(r)
  const anchors = runs.filter(anchor)
  const para: HfParagraph = { ...template, runs: runs.filter((r) => !anchor(r)) }
  if (template.ptabAligns || para.runs.some((run) => run.ptab))
    para.ptabAligns = para.runs.flatMap(({ text, ptab }) =>
      Array.from(text.matchAll(/\t/g), () => (ptab ? ptabAlignment(ptab) : undefined)),
    )
  if (anchors.length) para.anchors = anchors
  else delete para.anchors
  delete para.cells
  delete para.row
  const attrs = node.attrs ?? {}
  for (const key of HF_PARA_KEYS) {
    const v = attrs[key]
    if (v !== null && v !== undefined) Object.assign(para, { [key]: v })
    else delete (para as unknown as Record<string, unknown>)[key]
  }
  if (typeof attrs.tabStops === 'string') {
    try {
      const parsed: unknown = JSON.parse(attrs.tabStops)
      if (Array.isArray(parsed) && parsed.length > 0) para.tabStops = parsed
      else delete para.tabStops
    } catch {
      delete para.tabStops
    }
  } else delete para.tabStops
  // a blank line takes its own mark size; the old value would size a line that no longer exists
  if (para.runs.length > 0) delete para.emptyRunSizeHalfPoints
  if (para.styleId !== template.styleId) delete para.styleRun
  return para
}

/** Put edited box paragraphs and protected rows back at their original slots. */
export function hfValueFromDoc(
  doc: PmNode,
  base: HeaderFooter,
  initialDoc = hfDocJson(base),
): HeaderFooter {
  const paras = hfParasOf(base)
  const fallback: HfParagraph = paras
    .filter((p) => hfEditablePara(p) && p.txbxIndex === undefined)
    .at(-1) ?? { align: 'center', runs: [] }
  const initial = new Map(
    initialDoc.content?.map((node) => [node.attrs?.hfIndex, JSON.stringify(node)]),
  )
  const flow: HfParagraph[] = []
  const boxes = new Map<number, HfParagraph[]>()
  for (const node of doc.content ?? []) {
    const idx = node.attrs?.hfIndex
    const source = typeof idx === 'number' ? paras[idx] : undefined
    const template = source && hfEditablePara(source) ? source : fallback
    const para = JSON.stringify(node) === initial.get(idx) ? template : paraFromNode(node, template)
    if (para.txbxIndex === undefined) flow.push(para)
    else {
      const group = boxes.get(para.txbxIndex)
      if (group) group.push(para)
      else boxes.set(para.txbxIndex, [para])
    }
  }
  const next: HfParagraph[] = []
  const placedBoxes = new Set<number>()
  let fi = 0
  for (const p of paras) {
    if (!hfEditablePara(p)) next.push(p)
    else if (p.txbxIndex === undefined) {
      if (fi < flow.length) next.push(flow[fi++])
    } else if (!placedBoxes.has(p.txbxIndex)) {
      placedBoxes.add(p.txbxIndex)
      next.push(...(boxes.get(p.txbxIndex) ?? [{ ...p, runs: [] }]))
    }
  }
  next.push(...flow.slice(fi))
  const text = next
    .filter(hfEditablePara)
    .map((p) => p.runs.map((r: Run) => r.text).join(''))
    .join('')
  // fields are atoms here, so the flag follows the marks: a removed field must not
  // come back as the save path's appended page-number paragraph
  const pageNumber = next.some((p) => p.runs.some((r) => r.text.includes(PAGE_MARK)))
  return { ...base, text, paras: next, pageNumber }
}

/** Insert › Picture in an open strip: inline at the caret, as Word places it (Pictures) */
export function insertHfPicture(
  editor: Editor,
  picture: { base64: string; mime: string; widthPx: number; heightPx: number },
): boolean {
  const size = hfPictureSize(picture.widthPx, picture.heightPx)
  const dataUrl = `data:${picture.mime};base64,${picture.base64}`
  // its own Undo step, as in Word: neither the typing before nor after it joins it
  editor.view.dispatch(closeHistory(editor.state.tr))
  const done = insertInline(editor, { type: 'docInlineImage', attrs: { dataUrl, ...size } })
  editor.view.dispatch(closeHistory(editor.state.tr))
  return done
}

export function insertHfField(editor: Editor, kind: HfFieldKind): void {
  insertInline(editor, { type: 'hfField', attrs: { kind } })
}

/** DATE / TIME / FILENAME: cached result text under the instrField mark, like the body */
export function insertHfInstrField(editor: Editor, instr: string, value: string): void {
  editor
    .chain()
    .focus()
    .command(besideSelection)
    .insertContent({
      type: 'text',
      text: value || ' ',
      marks: [{ type: 'instrField', attrs: { instr } }],
    })
    .unsetMark('instrField')
    .run()
}

export const HF_COMMIT_EVENT = 'ai-docs-commit-tables'

/** focus moving here keeps the header editor open (ribbon formatting acts on it, Word-style) */
const KEEP_OPEN_SELECTOR =
  '.ribbon, [data-rb-panel], .modal, .modal-backdrop, .ctx-menu, [data-transcribe-dialog]'

export interface HfEditorHandle {
  editor: Editor
  /** current content when it differs from the mounted value */
  changed(): HeaderFooter | null
  /** commit (when changed), destroy the editor and report the exit */
  exit(): void
  /** destroy the editor without committing (the strip's ownership changed underneath it) */
  discard(): void
}

export function mountHfEditor(
  host: HTMLElement,
  opts: {
    value: HeaderFooter
    pageNo: string
    pageTotal: string
    spellcheck: boolean
    onCommit: (next: HeaderFooter) => void
    onExit: () => void
  },
): HfEditorHandle {
  const editor: Editor = new Editor({
    // tiptap's stylesheet ships as apps/docs/src/renderer/tiptap.css (Trusted Types)
    injectCSS: false,
    element: host,
    extensions: hfSubExtensions,
    content: hfDocJson(opts.value),
    editorProps: {
      transformPastedHTML: namePastedMissing,
      attributes: { class: 'page-hf-editor', spellcheck: opts.spellcheck ? 'true' : 'false' },
      handleKeyDown: (_view, event) => {
        if (event.key !== 'Escape' || isComposing(event)) return false
        event.preventDefault()
        queueMicrotask(exit)
        return true
      },
    },
    onFocus: () => setActiveSubEditor(editor),
    onTransaction: ({ transaction }) => notifySubEditorState(transaction.docChanged),
  })
  editor.view.dispatch(
    editor.state.tr.setMeta(hfFieldNumbersKey, { page: opts.pageNo, total: opts.pageTotal }),
  )
  // compared after schema normalization, so untouched null attrs never read as an edit
  const initialDoc = editor.getJSON() as PmNode
  const initialSig = JSON.stringify(initialDoc)

  const changed = (): HeaderFooter | null => {
    const doc = editor.getJSON() as PmNode
    return JSON.stringify(doc) === initialSig ? null : hfValueFromDoc(doc, opts.value, initialDoc)
  }
  let exited = false
  // not the host: the editor moves into the strip a new page layout draws
  const { dom } = editor.view
  const onCommitEvent = () => {
    const next = changed()
    if (next) opts.onCommit(next)
    exit()
  }
  const onFocusOut = (e: FocusEvent) => {
    const next = e.relatedTarget as HTMLElement | null
    if (next && (dom.contains(next) || next.closest(KEEP_OPEN_SELECTOR))) return
    if (next) return exit()
    // no relatedTarget: either a real blur or Blink blurring the strip a
    // re-pagination is about to detach (dispatched synchronously, host still
    // connected). Decide once the removal has run: a detached host is re-hosted
    // or exited by its owner
    queueMicrotask(() => {
      if (exited || !dom.isConnected) return
      if (document.activeElement && dom.contains(document.activeElement)) return
      exit()
    })
  }
  const close = (commit: boolean) => {
    if (exited) return
    exited = true
    dom.removeEventListener('focusout', onFocusOut)
    window.removeEventListener(HF_COMMIT_EVENT, onCommitEvent)
    const next = commit ? changed() : null
    dropActiveSubEditor(editor)
    editor.destroy()
    if (next) opts.onCommit(next)
    opts.onExit()
  }
  const exit = () => close(true)
  dom.addEventListener('focusout', onFocusOut)
  window.addEventListener(HF_COMMIT_EVENT, onCommitEvent)
  editor.commands.focus('end')
  return { editor, changed, exit, discard: () => close(false) }
}
