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
import { blockDecorationPlugin, containsNode } from '../local-edit'
import { markRevision } from '../revision-fields'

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

const runSize = (n: ProseMirrorNode | null): number | undefined =>
  n?.isText
    ? ((n.marks.find((m) => m.type.name === 'docTextStyle')?.attrs.sizeHalfPoints as
        number | undefined) ?? undefined)
    : undefined

/**
 * Word writes a drop cap as a paragraph of its own, a frame beside the paragraph after it
 * (docs/spec/docs-word-fidelity.md, 18). The longest is a short word; Insert › Drop Cap keeps
 * the letter in its paragraph.
 */
function standsAlone(node: ProseMirrorNode, doc: ProseMirrorNode, offset: number): boolean {
  const text = node.textContent.trim()
  const size = runSize(node.firstChild)
  return (
    // all of it at the initial's size: ordinary text joined to it makes it a paragraph
    node.children.every((child) => !child.isText || runSize(child) === size) &&
    text !== '' &&
    text.length <= 12 &&
    !/\s/.test(text) &&
    !!doc.nodeAt(offset + node.nodeSize)?.isTextblock
  )
}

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
              const firstSz = runSize(node.firstChild)
              let restSz: number | undefined
              node.forEach((child, _off, i) => {
                if (i === 0 || restSz !== undefined || !child.isText) return
                restSz = runSize(child) ?? 0
              })
              const ownSize =
                firstSz !== undefined &&
                (restSz !== undefined ? firstSz >= Math.max(restSz, 20) * 1.8 : firstSz >= 48)
              if (ownSize && standsAlone(node, state.doc, offset)) {
                const rtl = node.attrs.bidi || node.attrs.bidiInferred
                const side = rtl ? 'right' : 'left'
                const gap = /"hSpace":(\d+)/.exec(raw)?.[1]
                decos.push(
                  Decoration.node(offset, offset + node.nodeSize, {
                    class: 'drop-cap-frame doc-para-frame-float',
                    style: `float:${side};margin-${rtl ? 'left' : 'right'}:${Number(gap ?? 0) / 20}pt`,
                  }),
                )
                return
              }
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

type SdtState = { focused: boolean; marks: DecorationSet }
// a control over one or more blocks; the alias as written ('' for none: the label is looked
// up when shown, so it follows the UI language)
type SdtControl = {
  from: number
  to: number
  alias: string
  members: [number, number][]
  lit?: { alias: string; set: DecorationSet }
}
type CellControl = {
  alias?: string
  group?: number
  item?: boolean
  first?: boolean
  last?: boolean
}

const sdtPluginKey = new PluginKey<SdtState>('sdt')

const sdtAlias = (parsed: { alias?: string; tag?: string } | null) =>
  parsed?.alias || parsed?.tag || ''

// group keys stay apart across rebuilds of single tables
let tableKeys = 0
type CellMark = { alias: string; member: string; group: string }

/**
 * Block controls in the cells of one table (TableParagraph control). A paragraph Enter made
 * from a controlled one is where the save writes it (docs-source-roundtrip.md): outside the
 * control when made at the start of its first paragraph or after its last, except in a
 * repeating-section item.
 */
function tableCellMarks(table: ProseMirrorNode, tablePos: number, out: Decoration[]) {
  const key = ++tableKeys
  let cells = 0
  table.descendants((cell, cellAt) => {
    if (cell.type.name !== 'docTableCell' && cell.type.name !== 'docTableHeader') return true
    const cellPos = tablePos + 1 + cellAt
    const index = cells++
    const opened = new Set<number>()
    cell.forEach((para, offset) => {
      const raw = para.attrs?.cellSdt as string | null
      if (!raw) return
      let control: CellControl | null
      try {
        control = JSON.parse(raw)
      } catch {
        return
      }
      const source = para.attrs.cellSource as number | null
      // the save writes the parts before the kept one before it, the others after it
      const afterKept = source !== null && opened.has(source)
      const keeper = !para.attrs.cellBefore && source !== null && !afterKept
      if (keeper) opened.add(source)
      const outside =
        source === null || (!control?.item && (afterKept ? control?.last : control?.first))
      if (!keeper && outside) return
      const at = cellPos + 1 + offset
      const member = `${index}:${control?.group ?? 0}`
      out.push(
        Decoration.node(
          at,
          at + para.nodeSize,
          { 'data-sdt': 'true' },
          { alias: sdtAlias(control), member, group: `${key} ${member}` },
        ),
      )
    })
    return false
  })
}

function cellMarks(doc: ProseMirrorNode): DecorationSet {
  const decos: Decoration[] = []
  doc.forEach((node, pos) => {
    if (node.type.name === 'docTable') tableCellMarks(node, pos, decos)
  })
  return DecorationSet.create(doc, decos)
}

// only the tables an edit touched are read again; the other marks map through it
function mappedCellMarks(tr: Transaction, old: DecorationSet): DecorationSet {
  const touched = touchedTopLevelBlocks(tr)
  if (!touched) return cellMarks(tr.doc)
  let set = old.map(tr.mapping, tr.doc)
  const decos: Decoration[] = []
  for (const offset of touched) {
    const node = tr.doc.nodeAt(offset)
    if (!node) continue
    const end = offset + node.nodeSize
    const stale = set
      .find(offset, end)
      .filter((d) => d.from >= offset && d.to <= end)
      .sort((a, b) => a.from - b.from)
    const fresh: Decoration[] = []
    if (node.type.name === 'docTable') tableCellMarks(node, offset, fresh)
    // typing in a cell leaves its marks as they were; a remove over a long table is costly
    const same =
      fresh.length === stale.length &&
      fresh.every((d, i) => {
        const [a, b] = [d.spec as CellMark, stale[i]!.spec as CellMark]
        return (
          d.from === stale[i]!.from &&
          d.to === stale[i]!.to &&
          a.alias === b.alias &&
          a.member === b.member
        )
      })
    if (same) continue
    if (stale.length) set = set.remove(stale)
    decos.push(...fresh)
  }
  return decos.length ? set.add(tr.doc, decos) : set
}

// every control of a document, body and cell ones, built once per document
const controlIndex = new WeakMap<ProseMirrorNode, SdtControl[]>()

function controlsOf(doc: ProseMirrorNode, marks: DecorationSet): SdtControl[] {
  const known = controlIndex.get(doc)
  if (known) return known
  const list: SdtControl[] = []
  const groups = new Map<string, SdtControl>()
  const add = (from: number, to: number, alias: string, group?: string) => {
    const control = group === undefined ? undefined : groups.get(group)
    if (control) {
      control.to = to
      control.members.push([from, to])
      return
    }
    const added = { from, to, alias, members: [[from, to]] as [number, number][] }
    list.push(added)
    if (group !== undefined) groups.set(group, added)
  }
  // A multi-paragraph control (blocks sharing sdtShell.group, or cell paragraphs of one
  // control) is one control: the caret anywhere inside lights up every member.
  doc.forEach((node, offset) => {
    const raw = node.attrs?.sdtShell as string | null
    if (!raw) return
    let alias = ''
    let group: string | undefined
    try {
      const parsed = JSON.parse(raw)
      alias = sdtAlias(parsed)
      if (typeof parsed?.group === 'number') group = `body ${parsed.group}`
    } catch {
      /* ignore */
    }
    add(offset, offset + node.nodeSize, alias, group)
  })
  for (const d of marks.find().sort((a, b) => a.from - b.from)) {
    const spec = d.spec as CellMark
    add(d.from, d.to, spec.alias, spec.group)
  }
  controlIndex.set(doc, list)
  return list
}

export const SdtExtension = Extension.create({
  name: 'sdt',
  addProseMirrorPlugins() {
    return [
      new Plugin<SdtState>({
        key: sdtPluginKey,
        // focused = "editor focused"; decorations() can't reach the view, and focus changes
        // don't dispatch transactions on their own. Cell controls have no node attribute of
        // their own to render, so their hook is a decoration.
        state: {
          init: (_config, state) => ({ focused: false, marks: cellMarks(state.doc) }),
          apply: (tr, prev) => {
            const focused = (tr.getMeta(sdtPluginKey) as boolean | undefined) ?? prev.focused
            if (!tr.docChanged) return focused === prev.focused ? prev : { ...prev, focused }
            return { focused, marks: mappedCellMarks(tr, prev.marks) }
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
            // the innermost control around the selection: a cell control inside a body one
            let hit: SdtControl | undefined
            for (const c of controlsOf(state.doc, sdt.marks))
              if (from >= c.from && to <= c.to && (!hit || c.to - c.from < hit.to - hit.from))
                hit = c
            if (!hit) return sdt.marks
            const alias = hit.alias || t('editorContentControl')
            // caret moves inside one long control (a table of contents) reuse its set
            if (hit.lit?.alias !== alias) {
              const decos = hit.members.map(([start, end], i) =>
                Decoration.node(start, end, {
                  // one control-wide box: the alias tab renders once, on the first member
                  ...(i === 0 ? { 'data-sdt-alias': alias } : {}),
                  class: i === 0 ? 'has-sdt' : 'has-sdt has-sdt-follow',
                }),
              )
              hit.lit = { alias, set: sdt.marks.add(state.doc, decos) }
            }
            return hit.lit.set
          },
        },
      }),
    ]
  },
})

// ---- deleted paragraph mark (w:pPr/w:rPr/w:del) collapse extension ----

const paraMarkDelPluginKey = new PluginKey('paraMarkDel')

/** what a paragraph leaves where revisions of `kind` are hidden: its text without its mark,
 * nothing ('collapse'), or its mark alone ('empty') */
function paraEnd(node: ProseMirrorNode, kind: 'ins' | 'del'): '' | 'mark' | 'collapse' | 'empty' {
  if (!node.isTextblock) return ''
  const gone = node.children.every((child) => child.marks.some((m) => m.type.name === kind))
  if (markRevision(node, kind)) return gone ? 'collapse' : 'mark'
  return gone && node.childCount > 0 ? 'empty' : ''
}

/** all that the decorations read of a node */
function paraMarkup(node: ProseMirrorNode): string {
  const block = (node.attrs.blockRevision as { kind?: string } | null)?.kind ?? ''
  const { runsOn, sectionBreak, frame, pageBreakBefore } = node.attrs
  const on = (runsOn && !sectionBreak ? 'on' : '') + (frame || pageBreakBefore ? 'apart' : '')
  return block + on + paraEnd(node, 'ins') + (paraEnd(node, 'del') && `-${paraEnd(node, 'del')}`)
}

/** the next paragraph goes on in the line of `node`, whose mark is hidden; not the second half of
 * `node` itself when Enter parts it, which has its number still */
function runsOnInto(node: ProseMirrorNode, next: ProseMirrorNode | null): boolean {
  const { runsOn, sectionBreak, docxIndex } = node.attrs
  if (!runsOn || sectionBreak || node.type.name === 'docListItem') return false
  if (!next || !['docParagraph', 'docHeading'].includes(next.type.name)) return false
  return !next.attrs.frame && !next.attrs.pageBreakBefore && next.attrs.docxIndex !== docxIndex
}

/**
 * A paragraph whose mark is a tracked deletion and whose inline content is all
 * deleted leaves no trace in Word's balloon and final views; collapse it so
 * pagination matches. A paragraph that keeps visible text joins the next one in
 * the final views (Simple and No Markup), which the stylesheet lays out inline.
 * Original shows an inserted mark and inserted text the same way. A collapsed
 * paragraph between the two carries the join on (`-through`).
 */
export const ParaMarkDelExtension = Extension.create({
  name: 'paraMarkDel',
  addProseMirrorPlugins() {
    return [
      blockDecorationPlugin({
        key: paraMarkDelPluginKey,
        build(doc) {
          const decos: Decoration[] = []
          // the block the text before it runs on into
          const joined: Record<'ins' | 'del', ProseMirrorNode | null> = { ins: null, del: null }
          doc.descendants((node, offset, parent, index) => {
            // a whole table, picture or equation inserted or deleted: the views show or hide
            // it like text (docs-word-fidelity.md, 10)
            const block = (node.attrs?.blockRevision as { kind?: string } | null)?.kind
            if (block === 'del' || block === 'ins') {
              decos.push(
                Decoration.node(offset, offset + node.nodeSize, { class: `doc-block-${block}` }),
              )
              return false
            }
            const next = parent?.maybeChild(index + 1) ?? null
            if (runsOnInto(node, next)) {
              const end = offset + node.nodeSize
              decos.push(Decoration.node(offset, end, { class: 'doc-para-runs-on' }))
              decos.push(Decoration.node(end, end + next!.nodeSize, { class: 'doc-para-run-in' }))
            }
            for (const kind of ['ins', 'del'] as const) {
              const end = paraEnd(node, kind)
              if (!end) continue
              const through = end === 'collapse' && joined[kind] === node
              if (through || (end === 'mark' && node.type.name !== 'docListItem'))
                joined[kind] = next
              const names = [end !== 'empty' && `doc-para-mark-${kind}`]
              if (end !== 'mark') names.push(`doc-para-${kind}-${end}`)
              if (through) names.push(`doc-para-${kind}-through`)
              decos.push(
                Decoration.node(offset, offset + node.nodeSize, {
                  class: names.filter(Boolean).join(' '),
                }),
              )
            }
            return !node.isTextblock
          })
          return decos
        },
        needsRecompute: (block) => containsNode(block, (node) => paraMarkup(node) !== ''),
        // typing with Track Changes on keeps a paragraph all inserted
        reads: (block) => {
          let all = paraMarkup(block)
          block.descendants((node) => void (all += `|${paraMarkup(node)}`))
          return all
        },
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
          doc.descendants((node, offset) => {
            const raw = node.attrs?.pPrChange as string | null
            if (!raw) return !node.isTextblock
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
            return false
          })
          return decos
        },
        needsRecompute: (block) => containsNode(block, ({ attrs }) => !!attrs.pPrChange),
        // the original view restores the pre-revision format through these decorations
        signature: () => revisionDisplayState.mode,
      }),
    ]
  },
})
