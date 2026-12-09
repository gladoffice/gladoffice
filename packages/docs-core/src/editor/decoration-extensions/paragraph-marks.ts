// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { Extension } from '@tiptap/core'
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { t } from '../../i18n/locale'
import { revisionDisplayState } from '../marks'
import { borderMergeFlags, type ParaBorderAttrs } from '../para-border-merge'
import { appendsAtEnd, touchedTopLevelBlocks } from '../touched-blocks'
import { blockDecorationPlugin } from '../local-edit'

/**
 * Plugin state for inline decorations that are a pure function of each text
 * node: a full scan at init, then only the top-level blocks a transaction
 * touched recompute (a `decorations` prop rescanned the whole document on
 * every view update — tens of ms per keystroke on a 10k-paragraph file).
 */
function textDecorationState(
  key: PluginKey<DecorationSet>,
  decosOf: (node: ProseMirrorNode, pos: number, out: Decoration[]) => void,
) {
  const scan = (root: ProseMirrorNode, base: number, out: Decoration[]) =>
    root.descendants((node, pos) => {
      if (node.isText) decosOf(node, base + pos, out)
    })
  const full = (doc: ProseMirrorNode) => {
    const decos: Decoration[] = []
    scan(doc, 0, decos)
    return decos.length > 0 ? DecorationSet.create(doc, decos) : DecorationSet.empty
  }
  return {
    key,
    state: {
      init: (_config: unknown, state: EditorState) => full(state.doc),
      apply(tr: Transaction, old: DecorationSet) {
        if (!tr.docChanged) return old
        const touched = touchedTopLevelBlocks(tr)
        if (!touched) return full(tr.doc)
        let set = appendsAtEnd(tr) ? old : old.map(tr.mapping, tr.doc)
        const decos: Decoration[] = []
        for (const offset of touched) {
          const node = tr.doc.nodeAt(offset)
          if (!node) continue
          const end = offset + node.nodeSize
          const stale = set.find(offset, end).filter((d) => d.from >= offset && d.to <= end)
          if (stale.length) set = set.remove(stale)
          scan(node, offset + 1, decos)
        }
        return decos.length ? set.add(tr.doc, decos) : set
      },
    },
    props: {
      decorations(state: EditorState) {
        return key.getState(state)
      },
    },
  }
}

// ---- drop cap rendering extension ----

const dropCapPluginKey = new PluginKey<DecorationSet>('dropCap')

export const DropCapExtension = Extension.create({
  name: 'dropCap',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: dropCapPluginKey,
        props: {
          decorations(state) {
            const decos: Decoration[] = []
            state.doc.forEach((node, offset) => {
              const raw = node.attrs?.dropCap as string | null
              if (!raw) return
              // Word-imported caps store the enlarged size on the run itself
              // (a 52pt letter for lines=3): the 3em first-letter scale is only
              // for editor-created caps whose run keeps the body size —
              // stacking both painted an 8-line giant (real_run2/44). "Own
              // size" means the first run is already enlarged: clearly larger
              // than the paragraph's other text (or 24pt+ when the cap letter
              // is the whole paragraph) — an ordinary explicit body size on
              // the letter still gets the 3em scale (Bugbot).
              const szOf = (n: ProseMirrorNode | null): number | undefined =>
                n?.isText
                  ? ((n.marks.find((m) => m.type.name === 'docTextStyle')?.attrs.sizeHalfPoints as
                      number | undefined) ?? undefined)
                  : undefined
              const firstSz = szOf(node.firstChild)
              let restSz: number | undefined
              node.forEach((child, _off, i) => {
                if (i === 0 || restSz !== undefined || !child.isText) return
                restSz = szOf(child) ?? 0
              })
              const ownSize =
                firstSz !== undefined &&
                (restSz !== undefined ? firstSz >= Math.max(restSz, 20) * 1.8 : firstSz >= 48)
              decos.push(
                Decoration.node(offset, offset + node.nodeSize, {
                  'data-drop-cap': raw,
                  class: ownSize ? 'has-drop-cap drop-cap-own-size' : 'has-drop-cap',
                }),
              )
            })
            return decos.length > 0 ? DecorationSet.create(state.doc, decos) : DecorationSet.empty
          },
        },
      }),
    ]
  },
})

// ---- whitespace-only run line height (Word ignores their font size) ----

const wsRunPluginKey = new PluginKey<DecorationSet>('wsRunLineHeight')

/**
 * Word ignores the font size of whitespace-only runs (spaces/tabs) for line
 * height (tdf#137335): the oversized whitespace keeps its advance but the line
 * box stays governed by the text portions (strut on blank lines). Recomputed
 * from the live text so editing into such a run drops the suppression, and a
 * character style's font size is covered the same as a direct w:sz.
 */
export const WsRunLineHeightExtension = Extension.create({
  name: 'wsRunLineHeight',
  addProseMirrorPlugins() {
    return [
      new Plugin(
        textDecorationState(wsRunPluginKey, (node, pos, decos) => {
          if (!node.text || !/^[ \t]+$/.test(node.text)) return
          // only runs with a font-size source can inflate the line
          const styled = node.marks.some(
            (m) => m.type.name === 'docTextStyle' && (m.attrs.sizeHalfPoints || m.attrs.styleId),
          )
          if (!styled) return
          decos.push(Decoration.inline(pos, pos + node.nodeSize, { class: 'doc-ws-run' }))
        }),
      ),
    ]
  },
})

// ---- hinted East Asian curly quotes (w:hint="eastAsia") ----

const eaHintQuotesPluginKey = new PluginKey<DecorationSet>('eaHintQuotes')

/** the run's own w:rFonts carries w:hint="eastAsia" (revision snapshots inside w:rPrChange don't count) */
const EA_HINT_RE = /<w:rFonts\b[^>]*\bw:hint="eastAsia"/

const EA_QUOTES_RE = /[‘’“”]+/g

/** quote ranges of `text` that Word renders with the East Asian font; exported for tests */
export function eaHintQuoteRanges(
  rawRPr: string | null | undefined,
  text: string,
): Array<{ from: number; to: number }> {
  if (!rawRPr || !text || !/[‘’“”]/.test(text)) return []
  if (!EA_HINT_RE.test(rawRPr.replace(/<w:rPrChange[\s\S]*?<\/w:rPrChange>/, ''))) return []
  const ranges: Array<{ from: number; to: number }> = []
  for (const m of text.matchAll(EA_QUOTES_RE)) {
    ranges.push({ from: m.index, to: m.index + m[0].length })
  }
  return ranges
}

/**
 * Curly quotes U+2018/2019/201C/201D are dual-width codepoints: Word renders
 * them with the run's East Asian font (fullwidth advance) iff the run's
 * w:rFonts carries w:hint="eastAsia" — surrounding text and w:lang play no
 * part (Word for Mac probe 2026-09-01). Chromium resolves them through the
 * Latin head of the font chain (halfwidth), so hinted quotes get a
 * display-only decoration whose bundled CJK face restores the 1em advance.
 */
export const EaHintQuotesExtension = Extension.create({
  name: 'eaHintQuotes',
  addProseMirrorPlugins() {
    return [
      new Plugin(
        textDecorationState(eaHintQuotesPluginKey, (node, pos, decos) => {
          if (!node.text) return
          const style = node.marks.find((m) => m.type.name === 'docTextStyle')
          const raw = style?.attrs.rawRPr as string | null | undefined
          for (const r of eaHintQuoteRanges(raw, node.text)) {
            decos.push(Decoration.inline(pos + r.from, pos + r.to, { class: 'doc-ea-quotes' }))
          }
        }),
      ),
    ]
  },
})

// ---- adjacent-paragraph border merging (Word border groups) ----

const paraBorderMergePluginKey = new PluginKey('paraBorderMerge')

/**
 * Word border groups (ECMA-376 §17.3.1.24): adjacent top-level paragraphs with
 * identical borders/shading draw top/bottom lines only at the group edges.
 * Display-only classes; the borders attrs still serialize unchanged on save.
 */
export const ParaBorderMergeExtension = Extension.create({
  name: 'paraBorderMerge',
  addProseMirrorPlugins() {
    return [
      blockDecorationPlugin({
        key: paraBorderMergePluginKey,
        build(doc) {
          const items: ParaBorderAttrs[] = []
          const spans: Array<{ from: number; to: number }> = []
          doc.forEach((node, offset) => {
            // non-paragraph blocks (tables...) enter as border-less entries: they break adjacency
            items.push(node.isTextblock ? (node.attrs as ParaBorderAttrs) : {})
            spans.push({ from: offset, to: offset + node.nodeSize })
          })
          const decos: Decoration[] = []
          borderMergeFlags(items).forEach((f, i) => {
            if (!f.suppressTop && !f.suppressBottom) return
            const cls = [
              f.suppressTop ? 'pbdr-suppress-top' : '',
              f.suppressBottom ? 'pbdr-suppress-bottom' : '',
            ]
              .filter(Boolean)
              .join(' ')
            decos.push(Decoration.node(spans[i].from, spans[i].to, { class: cls }))
          })
          return decos
        },
        // a bordered block can join or leave a group; a border-less one only
        // matters when it was grouped before (then it carried a decoration)
        needsRecompute: (node) => {
          if (!node.isTextblock) return false
          const a = node.attrs as ParaBorderAttrs
          return !!(a.borders || a.borderLines || a.shadingFill || a.shadingDisplay)
        },
      }),
    ]
  },
})

// ---- SDT (structured document tag) rendering extension ----

type SdtEntry = { offset: number; end: number; alias: string; group?: string }
type SdtState = { focused: boolean; cells: SdtEntry[]; marks: DecorationSet }

const sdtPluginKey = new PluginKey<SdtState>('sdt')

const sdtAlias = (parsed: { alias?: string; tag?: string } | null) =>
  parsed?.alias || parsed?.tag || t('editorContentControl')

/**
 * Block controls in table cells (TableParagraph control). A paragraph Enter made from a
 * controlled one is outside the control, as the save writes it (docs-source-roundtrip.md):
 * the part marked cellBefore and any part after the first, except in a repeating-section item.
 */
function cellSdtEntries(doc: ProseMirrorNode): SdtEntry[] {
  const out: SdtEntry[] = []
  doc.forEach((table, tablePos) => {
    if (table.type.name !== 'docTable') return
    table.descendants((cell, cellAt) => {
      if (cell.type.name !== 'docTableCell' && cell.type.name !== 'docTableHeader') return true
      const cellPos = tablePos + 1 + cellAt
      const opened = new Set<number>()
      cell.forEach((para, offset) => {
        const raw = para.attrs?.cellSdt as string | null
        if (!raw) return
        let control: { alias?: string; group?: number; item?: boolean } | null
        try {
          control = JSON.parse(raw)
        } catch {
          return
        }
        const source = para.attrs.cellSource as number | null
        const first = !para.attrs.cellBefore && source !== null && !opened.has(source)
        if (first) opened.add(source)
        if (!first && !control?.item) return
        const at = cellPos + 1 + offset
        out.push({
          offset: at,
          end: at + para.nodeSize,
          alias: sdtAlias(control),
          group: `${cellPos}:${control?.group ?? 0}`,
        })
      })
      return false
    })
  })
  return out
}

const cellSdtMarks = (doc: ProseMirrorNode, cells: SdtEntry[]) =>
  DecorationSet.create(
    doc,
    cells.map((e) => Decoration.node(e.offset, e.end, { 'data-sdt': 'true' })),
  )

export const SdtExtension = Extension.create({
  name: 'sdt',
  addProseMirrorPlugins() {
    return [
      new Plugin<SdtState>({
        key: sdtPluginKey,
        // focused = "editor focused"; decorations() can't reach the view, and focus changes
        // don't dispatch transactions on their own. Cell controls have no node attribute of
        // their own to render, so their hook is a decoration, recomputed on doc changes.
        state: {
          init: (_config, state) => {
            const cells = cellSdtEntries(state.doc)
            return { focused: false, cells, marks: cellSdtMarks(state.doc, cells) }
          },
          apply: (tr, prev) => {
            const focused = (tr.getMeta(sdtPluginKey) as boolean | undefined) ?? prev.focused
            if (!tr.docChanged) return focused === prev.focused ? prev : { ...prev, focused }
            const cells = cellSdtEntries(tr.doc)
            return { focused, cells, marks: cellSdtMarks(tr.doc, cells) }
          },
        },
        // after a ribbon click the editor's own blur already fired (with a
        // relatedTarget), so a later alt-tab only blurs the ribbon control;
        // the window blur is the reliable "chrome must disappear" signal
        view: (editorView) => {
          const onWindowBlur = () => {
            if (sdtPluginKey.getState(editorView.state)?.focused) {
              editorView.dispatch(editorView.state.tr.setMeta(sdtPluginKey, false))
            }
          }
          window.addEventListener('blur', onWindowBlur)
          return { destroy: () => window.removeEventListener('blur', onWindowBlur) }
        },
        props: {
          handleDOMEvents: {
            focus: (view) => {
              view.dispatch(view.state.tr.setMeta(sdtPluginKey, true))
              return false
            },
            blur: (view, event) => {
              // Word keeps control chrome while formatting from the toolbar:
              // only clear when focus leaves the document (relatedTarget null —
              // window switch / screenshot), not on ribbon clicks
              if ((event as FocusEvent).relatedTarget) return false
              view.dispatch(view.state.tr.setMeta(sdtPluginKey, false))
              return false
            },
          },
          decorations(state) {
            // Word shows content-control chrome only while the editor has focus
            // and the cursor is inside the control; a static document view
            // (export, screenshot, unfocused window) renders the content alone.
            // "Inside" means fully contained — a doc-wide selection (initial
            // AllSelection, ctrl-A) must not light up every control.
            const sdt = sdtPluginKey.getState(state)!
            if (!sdt.focused) return sdt.marks
            const { from, to } = state.selection
            // A multi-paragraph control (blocks sharing sdtShell.group, or cell paragraphs of
            // one control) is one control: the caret anywhere inside lights up every member.
            const entries: SdtEntry[] = []
            state.doc.forEach((node, offset) => {
              const raw = node.attrs?.sdtShell as string | null
              if (!raw) return
              let alias = ''
              let group: string | undefined
              try {
                const parsed = JSON.parse(raw)
                alias = sdtAlias(parsed)
                if (typeof parsed?.group === 'number') group = String(parsed.group)
              } catch {
                /* ignore */
              }
              entries.push({ offset, end: offset + node.nodeSize, alias, group })
            })
            entries.push(...sdt.cells)
            const rangeOf = (e: SdtEntry): [number, number] => {
              if (e.group === undefined) return [e.offset, e.end]
              const members = entries.filter((m) => m.group === e.group)
              return [members[0].offset, members[members.length - 1].end]
            }
            const hit = entries.find((e) => {
              const [start, end] = rangeOf(e)
              return from >= start && to <= end
            })
            if (!hit) return sdt.marks
            const members =
              hit.group === undefined ? [hit] : entries.filter((m) => m.group === hit.group)
            const decos = members.map((m, i) =>
              Decoration.node(m.offset, m.end, {
                // one control-wide box: the alias tab renders once, on the first member
                ...(i === 0 ? { 'data-sdt-alias': m.alias } : {}),
                class: i === 0 ? 'has-sdt' : 'has-sdt has-sdt-follow',
              }),
            )
            return sdt.marks.add(state.doc, decos)
          },
        },
      }),
    ]
  },
})

// ---- move revision rendering extension ----

const moveRevisionPluginKey = new PluginKey('moveRevision')

export const MoveRevisionExtension = Extension.create({
  name: 'moveRevision',
  addProseMirrorPlugins() {
    return [
      blockDecorationPlugin({
        key: moveRevisionPluginKey,
        build(doc) {
          const decos: Decoration[] = []
          doc.forEach((node, offset) => {
            const rev = node.attrs?.moveRevision as string | null
            if (!rev) return
            decos.push(
              Decoration.node(offset, offset + node.nodeSize, {
                'data-move-revision': rev,
                class: rev === 'from' ? 'has-move-from' : 'has-move-to',
              }),
            )
          })
          return decos
        },
        needsRecompute: (node) => !!node.attrs?.moveRevision,
      }),
    ]
  },
})

// ---- deleted paragraph mark (w:pPr/w:rPr/w:del) collapse extension ----

const paraMarkDelPluginKey = new PluginKey('paraMarkDel')

/**
 * A paragraph whose mark is a tracked deletion and whose inline content is all
 * deleted leaves no trace in Word's balloon and final views; collapse it so
 * pagination matches. A paragraph that keeps visible text joins the next one in
 * the final views (Simple and No Markup), which the stylesheet lays out inline.
 */
export const ParaMarkDelExtension = Extension.create({
  name: 'paraMarkDel',
  addProseMirrorPlugins() {
    return [
      blockDecorationPlugin({
        key: paraMarkDelPluginKey,
        build(doc) {
          const decos: Decoration[] = []
          doc.forEach((node, offset) => {
            // a whole paragraph (or table) inserted or deleted: the views show or hide it
            // like its text (docs-word-fidelity.md, 10)
            const block = (node.attrs?.blockRevision as { kind?: string } | null)?.kind
            if (block === 'del' || block === 'ins') {
              decos.push(
                Decoration.node(offset, offset + node.nodeSize, { class: `doc-block-${block}` }),
              )
              return
            }
            if (!node.attrs?.paraMarkDel) return
            let visible = false
            node.forEach((child) => {
              if (!child.marks.some((m) => m.type.name === 'del')) visible = true
            })
            decos.push(
              Decoration.node(offset, offset + node.nodeSize, {
                class: visible ? 'doc-para-mark-del' : 'doc-para-mark-del doc-para-del-collapse',
              }),
            )
          })
          return decos
        },
        needsRecompute: (node) => !!node.attrs?.paraMarkDel || !!node.attrs?.blockRevision,
      }),
    ]
  },
})

// ---- pPrChange (tracked paragraph format) rendering extension ----

const pPrChangePluginKey = new PluginKey('pPrChange')

export const PPrChangeExtension = Extension.create({
  name: 'pPrChange',
  addProseMirrorPlugins() {
    return [
      blockDecorationPlugin({
        key: pPrChangePluginKey,
        build(doc) {
          const decos: Decoration[] = []
          doc.forEach((node, offset) => {
            const raw = node.attrs?.pPrChange as string | null
            if (!raw) return
            let author = ''
            let old: Record<string, unknown> = {}
            try {
              const parsed = JSON.parse(raw)
              author = parsed?.author || ''
              old = (parsed?.old ?? {}) as Record<string, unknown>
            } catch {
              /* ignore */
            }
            // original view: override with the pre-revision paragraph format (mirroring the restore subset of revisions.ts reject)
            let style = ''
            if (revisionDisplayState.mode === 'original') {
              const styles = [
                `text-align:${(old.align as string) ?? 'start'}`,
                `margin-left:${old.indentLeft ? Number(old.indentLeft) / 20 : 0}pt`,
                `margin-right:${old.indentRight ? Number(old.indentRight) / 20 : 0}pt`,
                `text-indent:${old.indentFirstLine ? Number(old.indentFirstLine) / 20 : 0}pt`,
                `margin-top:${old.spaceBefore ? Number(old.spaceBefore) / 20 : 0}pt`,
                `margin-bottom:${old.spaceAfter ? Number(old.spaceAfter) / 20 : 0}pt`,
                `background:${old.shadingFill ? `#${old.shadingFill}` : 'transparent'}`,
              ]
              if (old.lineRule === 'exact' || old.lineRule === 'atLeast') {
                styles.push(`line-height:${Number(old.lineRawTwips || 240) / 20}pt`)
              } else if (old.lineSpacing) {
                styles.push(`line-height:${Number(old.lineSpacing) * 1.2}`)
              } else {
                styles.push('line-height:inherit')
              }
              style = styles.join(';')
            }
            decos.push(
              Decoration.node(offset, offset + node.nodeSize, {
                'data-ppr-change-author': author,
                'data-ppr-change-label': t('editorFormatRevision'),
                class: 'has-ppr-change',
                ...(style ? { style } : {}),
              }),
            )
          })
          return decos
        },
        needsRecompute: (node) => !!node.attrs?.pPrChange,
        // the original view restores the pre-revision format through these decorations
        signature: () => revisionDisplayState.mode,
      }),
    ]
  },
})
