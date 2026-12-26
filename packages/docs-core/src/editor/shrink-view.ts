// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * The measure → decorate → re-measure loop the CJK punctuation shrink and the justify
 * shrink extensions share (cjk-punct-shrink.ts, justify-shrink.ts): the plugin that holds
 * the decorations, and the view that re-measures on edits, resizes, font loads, the
 * document stylesheet and phased content, retries a layout that is not ready, and freezes
 * a layout that does not converge. Each extension supplies its candidates, its paragraph
 * measurement, its signature and its decorations.
 */
import { Plugin, type EditorState, type PluginKey, type PluginView } from '@tiptap/pm/state'
import { type Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { onFontsLoaded } from '@gladoffice/platform/font-loads'
import { linesDown } from '../upright-rects'
import { SettledParagraphCache, noteFloatTransaction } from './settled-measure'
import { PHASED_CONTENT_SETTLED_EVENT, isPhasedContentPending } from '../phased-content'

export function lineMeasure(el: HTMLElement, cs: CSSStyleDeclaration) {
  // vertical text is measured along its lines, which run down
  const upright =
    cs.writingMode === 'horizontal-tb' ? null : el.closest<HTMLElement>('.doc-vert-block')
  const turn = upright && linesDown(upright)
  const contentW = upright
    ? el.clientHeight - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0)
    : el.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0)
  return { turn, contentW }
}

/** dispatched on document after the doc-scoped <style> commits (App) */
export const DOC_CSS_COMMITTED_EVENT = 'gladoffice:doc-css'

/** dispatched on the editor's DOM, its page gaps off, before its lines are cut into printed pages */
export const PRINT_LINES_EVENT = 'gladoffice:print-lines'

const MEASURE_RETRY_MAX = 10
const MEASURE_SIGS_MAX = 12

/**
 * The plugin holding a shrink extension's decorations; a transaction's meta replaces them.
 * The meta array is copied: DecorationSet.create nulls out the entries of the array it is
 * handed, and the App-level 'transaction' listener reads the same array.
 */
export function shrinkPlugin(
  key: PluginKey<DecorationSet>,
  view: (view: EditorView) => PluginView,
): Plugin<DecorationSet> {
  return new Plugin({
    key,
    state: {
      init: () => DecorationSet.empty,
      apply(tr, old) {
        noteFloatTransaction(tr)
        const meta = tr.getMeta(key) as Decoration[] | undefined
        if (meta)
          return meta.length > 0 ? DecorationSet.create(tr.doc, [...meta]) : DecorationSet.empty
        return old.map(tr.mapping, tr.doc)
      },
    },
    props: {
      decorations(state) {
        return this.getState(state)
      },
    },
    view,
  })
}

export interface ShrinkViewOptions<T> {
  key: PluginKey<DecorationSet>
  /** names the extension in the "did not converge" warning */
  name: string
  /** whether the extension decorates at all (read on every pass) */
  enabled: () => boolean
  /** re-bases a stored result to a paragraph that moved by delta */
  shift: (result: T[], delta: number) => T[]
  /** what the convergence check compares of each result */
  signature: (result: T) => unknown[]
  decoration: (result: T) => Decoration
  /** a font finished loading, before everything re-measures */
  fontsLoaded?: () => void
}

/**
 * The shared view. Subclasses implement `isCandidate` and `measureParagraph` and call
 * `start()` at the end of their constructor, once their own fields are set.
 */
export abstract class ShrinkView<T> implements PluginView {
  private lastSig = ''
  private results: SettledParagraphCache<T[]>
  private seenSigs = new Set<string>()
  private frozen = false
  private retryRaf = 0
  private retries = 0
  private resizeObserver?: ResizeObserver
  private lastDomWidth = -1
  private stopFonts?: () => void
  private onFontsLoaded = () => {
    this.options.fontsLoaded?.()
    this.invalidate()
    this.measure()
  }
  // style-level w:jc arrives with the doc stylesheet after setContent measured
  private onDocCss = () => {
    this.invalidate()
    this.measure()
  }
  private onPhasedSettled = () => {
    this.invalidate()
    this.measure()
  }
  // A decoration made for a stand-in font, or beside a page gap, holds the line break it was
  // measured on. Only here, not at each font load: starting over costs the canvas a layout.
  private onPrintLines = () => {
    if (!this.options.enabled() || isPhasedContentPending(this.view)) return
    this.invalidate()
    const { key } = this.options
    const { state } = this.view
    // the dropped decorations bring `update`, which measures
    if (key.getState(state) === DecorationSet.empty) this.measure()
    else this.view.dispatch(state.tr.setMeta(key, []).setMeta('addToHistory', false))
  }

  constructor(
    protected view: EditorView,
    private options: ShrinkViewOptions<T>,
  ) {
    this.results = new SettledParagraphCache<T[]>(options.shift, (r) => r.length === 0)
  }

  /** which text blocks are measured at all */
  protected abstract isCandidate(node: ProseMirrorNode): boolean

  /** null = not measurable right now (hidden / not mounted) → retry */
  protected abstract measureParagraph(
    node: ProseMirrorNode,
    pos: number,
    el: HTMLElement,
  ): T[] | null

  protected start() {
    const { view } = this
    this.measure()
    this.stopFonts = onFontsLoaded(this.onFontsLoaded)
    document.addEventListener(DOC_CSS_COMMITTED_EVENT, this.onDocCss)
    document.addEventListener(PHASED_CONTENT_SETTLED_EVENT, this.onPhasedSettled)
    view.dom.addEventListener(PRINT_LINES_EVENT, this.onPrintLines)
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        const w = this.view.dom.offsetWidth
        if (w === this.lastDomWidth) return
        this.lastDomWidth = w
        this.invalidate()
        this.measure()
      })
      this.resizeObserver.observe(view.dom)
    }
  }

  /** layout input changed (resize, fonts, stylesheet): every paragraph re-measures */
  private invalidate() {
    this.results.clear()
    this.restartConvergence()
  }

  private restartConvergence() {
    this.seenSigs.clear()
    this.frozen = false
    // decorations may have been dropped with the old doc (setContent/reload):
    // an unchanged shrink list must still re-dispatch
    this.lastSig = ''
  }

  update(view: EditorView, prevState: EditorState) {
    const { key } = this.options
    if (view.state.doc !== prevState.doc) {
      // untouched paragraphs keep their settled results (keyed on node identity)
      this.restartConvergence()
    } else if (key.getState(view.state) === key.getState(prevState)) {
      return
    }
    this.measure()
  }

  destroy() {
    this.stopFonts?.()
    document.removeEventListener(DOC_CSS_COMMITTED_EVENT, this.onDocCss)
    document.removeEventListener(PHASED_CONTENT_SETTLED_EVENT, this.onPhasedSettled)
    this.view.dom.removeEventListener(PRINT_LINES_EVENT, this.onPrintLines)
    this.resizeObserver?.disconnect()
    if (this.retryRaf) cancelAnimationFrame(this.retryRaf)
  }

  private scheduleRetry() {
    if (this.retryRaf || this.retries >= MEASURE_RETRY_MAX) return
    this.retries++
    this.retryRaf = requestAnimationFrame(() => {
      this.retryRaf = 0
      this.measure()
    })
  }

  private measure() {
    if (this.retryRaf) {
      cancelAnimationFrame(this.retryRaf)
      this.retryRaf = 0
    }
    const { view } = this
    const { key } = this.options
    // a streamed tail is still landing: measured once, when it has (settled event)
    if (isPhasedContentPending(view)) return
    // PDF export parks the editor subtree (.app.pv-exporting); any layout
    // read here would force the parked document to re-lay out per print chunk
    if (view.dom.closest('.app.pv-exporting')) {
      this.retries = 0
      this.scheduleRetry()
      return
    }
    const old = key.getState(view.state)
    if (!this.options.enabled()) {
      if (old && old !== DecorationSet.empty)
        view.dispatch(view.state.tr.setMeta(key, []).setMeta('addToHistory', false))
      return
    }
    if (!view.dom.isConnected) {
      this.scheduleRetry()
      return
    }

    const paras: Array<{ node: ProseMirrorNode; pos: number }> = []
    view.state.doc.descendants((node, pos) => {
      if (!node.isTextblock) return true
      if (this.isCandidate(node)) paras.push({ node, pos })
      return false
    })

    const shrinks: T[] = []
    let measurable = paras.length === 0
    this.results.beginPass(view)
    const topLevel = SettledParagraphCache.topLevelDom(view)
    for (const para of paras) {
      const measured = this.results.measure(
        view,
        para.node,
        para.pos,
        (el) => this.measureParagraph(para.node, para.pos, el),
        topLevel.get(para.node),
      )
      if (!measured) continue
      measurable = true
      shrinks.push(...measured)
    }
    if (!measurable) {
      this.scheduleRetry()
      return
    }
    this.retries = 0

    const sig = JSON.stringify(shrinks.map(this.options.signature))
    if (sig === this.lastSig) return
    if (this.frozen) return
    if (this.seenSigs.has(sig) || this.seenSigs.size >= MEASURE_SIGS_MAX) {
      this.frozen = true
      console.warn(
        `[docs] ${this.options.name} layout did not converge; keeping current decorations`,
      )
      return
    }
    this.seenSigs.add(sig)
    this.lastSig = sig

    if (shrinks.length === 0 && (!old || old === DecorationSet.empty)) return
    view.dispatch(
      view.state.tr
        .setMeta(key, shrinks.map(this.options.decoration))
        .setMeta('addToHistory', false),
    )
  }
}
