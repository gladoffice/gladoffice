// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { scrollIntoViewGently } from '@gladoffice/ui/scroll-into-view'
import { linkTarget } from '@gladoffice/docs-core/editor/link-actions'
import { findFloatImageAt, runPicturePos } from '@gladoffice/docs-core/editor/extensions'
import { NodeSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import type { HfView } from './doc-state'
import {
  mountHfEditor,
  insertHfField,
  insertHfInstrField,
  insertHfPicture,
} from '@gladoffice/docs-core/editor/hf-editor'
import { formatPageNumber } from '@gladoffice/docs-core/pagination'
import type { HfAction, HfEditingInfo } from './header-footer-ui'
import {
  hfHasPageField,
  hfWithoutPageMarks,
  hfWithPageNumber,
} from '@gladoffice/docs-core/editor/hf-dom'
import { withPlace } from '@gladoffice/docs-core/editor/paste-source'
import { pickedPicture } from '@gladoffice/docs-core/editor/image-actions'
import { focusDocumentNow } from './ribbon-focus'
import { appIpc } from '@gladoffice/platform/desktop-window'
import { flushSync, untrack } from 'svelte'
import { installSelectionBar } from '@gladoffice/docs-core/editor/selection-bar'
import type { DocumentState } from './document-state.svelte'
import type { DocumentPanels } from './document-panels.svelte'
import type { DocumentFile } from './document-file.svelte'
import type { DocumentEditor } from './document-editor.svelte'
import type { DocumentHf } from './document-hf.svelte'
import type { DocumentSections } from './document-sections.svelte'
import type { DocumentActions } from './document-actions.svelte'
import type { DocumentLayout } from './document-layout.svelte'
import type { DocumentControllerOptions, StoreUndo } from './document-controller.svelte'

type DocumentMouseEvent = MouseEvent

/**
 * Clicks, double clicks and the context menu on the document, links and anchors, and editing
 * headers and footers from the page (document-controller.svelte.ts).
 */
export function createDocumentEvents(
  options: DocumentControllerOptions,
  st: DocumentState,
  panels: DocumentPanels,
  file: DocumentFile,
  ed: DocumentEditor,
  hf: DocumentHf,
  sect: DocumentSections,
  actions: DocumentActions,
  layout: DocumentLayout,
  late: StoreUndo,
) {
  const {
    hfEditorRef,
    setHfEditing,
    setHfAreaEditRequest,
    setEvenOddHf,
    setEvenOddHfDirty,
    setStatus,
    t,
    toggleTitlePg,
    exposeOnWindow,
  } = st
  const { setShowComments, setCtxMenu } = panels
  const { editor } = ed
  const { commitHfAt, setHfLink, setHfDistance, hfLinkedAt } = hf
  const { exportHtml } = actions
  let spellTarget: (typeof import('./desktop-spelling'))['spellTargetFrom'] | undefined
  const jumpToAnchor = $derived.by(() => {
    void [st.doc]
    return (anchor: string, tocTitle = '') => {
      let target: Element | null = null
      if (anchor && st.doc) {
        const block = st.doc.parsed.blocks.find((b) =>
          b.originalXml?.includes(`w:name="${anchor}"`),
        )
        if (block && block.docxIndex !== null) {
          target =
            options.root()?.querySelector(`.ProseMirror [data-idx="${block.docxIndex}"]`) ?? null
        }
      }
      const title = tocTitle.replace(/\s+/g, '')
      if (!target && title) {
        target =
          [
            ...(options
              .root()
              ?.querySelectorAll(
                '.ProseMirror h1, .ProseMirror h2, .ProseMirror h3, .ProseMirror h4, .ProseMirror h5, .ProseMirror h6',
              ) ?? []),
          ].find((h) => (h.textContent ?? '').replace(/\s+/g, '') === title) ?? null
      }
      scrollIntoViewGently(target, { block: 'start' })
    }
  })

  const openLink = $derived.by(() => {
    void [jumpToAnchor]
    return (href: string, tocTitle = '') => {
      const target = linkTarget(href)
      if (target?.kind === 'external') window.open(target.url, '_blank', 'noopener,noreferrer')
      else if (target?.kind === 'anchor' || tocTitle) {
        jumpToAnchor(target?.kind === 'anchor' ? target.name : '', tocTitle)
      }
    }
  })

  const onDocClick = $derived.by(() => {
    void [panels.comments, openLink, jumpToAnchor]
    return (e: DocumentMouseEvent) => {
      const commentSpan = (e.target as HTMLElement).closest('.doc-comment') as HTMLElement | null
      if (commentSpan) {
        const ids = (commentSpan.dataset.commentIds ?? '').split(' ')
        if (panels.comments.some((c) => !c.done && ids.includes(c.id))) setShowComments(true)
      }
      const mod = e.metaKey || e.ctrlKey
      // read-only display anchors are outside contenteditable and would navigate
      // the renderer in place
      const a = (e.target as HTMLElement).closest('a[href]') as HTMLAnchorElement | null
      if (a) {
        e.preventDefault()
        if (mod) openLink(a.getAttribute('href') ?? '')
        return
      }
      if (!mod) return
      const line = (e.target as HTMLElement).closest('.doc-toc-line') as HTMLElement | null
      if (line) jumpToAnchor(line.dataset.tocAnchor ?? '', line.dataset.tocTitle ?? '')
    }
  })

  // Windows sends contextmenu at the button's release: by then the press may have taken the
  // selection from a picture, whose ribbon tab is higher, and moved the page under the pointer
  let pressed:
    | { x: number; y: number; target: HTMLElement; picture: HTMLElement | null; pos?: number }
    | undefined
  const onDocMouseDown = (e: DocumentMouseEvent) => {
    const { clientX: x, clientY: y } = e
    pressed =
      e.button === 2 && editor
        ? {
            x,
            y,
            target: e.target as HTMLElement,
            picture: findFloatImageAt(x, y),
            pos: editor.view.posAtCoords({ left: x, top: y })?.pos,
          }
        : undefined
  }
  /** what lay under the pointer as the button went down there, else what lies there now */
  const underPointer = (view: EditorView, e: DocumentMouseEvent) => {
    const { clientX: x, clientY: y } = e
    const press = pressed
    pressed = undefined
    // a hand moves a little between press and release
    return press && Math.hypot(press.x - x, press.y - y) < 4
      ? press
      : {
          target: e.target as HTMLElement,
          picture: findFloatImageAt(x, y),
          pos: view.posAtCoords({ left: x, top: y })?.pos,
        }
  }

  const onDocContextMenu = $derived.by(() => {
    void [st.readMode, file.isProtected, editor]
    return (e: DocumentMouseEvent) => {
      if (st.readMode || file.isProtected) return
      // keyboard-invoked (Shift+F10 / menu key), open at the caret: Chromium reports the
      // focused element's position with button -1, other engines report no position
      const fromKeyboard = e.button === -1 || (e.clientX === 0 && e.clientY === 0)
      // the desktop app's spelling also serves a header, footer or text box being edited
      const spell = st.spellcheckActive
        ? (spellTarget?.(fromKeyboard ? null : { x: e.clientX, y: e.clientY }) ?? null)
        : null
      const inBody = !!(e.target as HTMLElement).closest('.doc-page')
      if (!inBody && !spell) return
      // A browser shows its own menu unless prevented. Shift+right-click
      // keeps it, the only place its spelling suggestions appear.
      if (e.shiftKey && !fromKeyboard) return
      e.preventDefault()
      let x = e.clientX
      let y = e.clientY
      let pos: number | null = null
      if (fromKeyboard && spell && spell.editor !== editor) {
        const c = spell.editor.view.coordsAtPos(spell.to)
        x = c.left
        y = c.bottom
      } else if (fromKeyboard && editor) {
        pos = editor.state.selection.head
        const c = editor.view.coordsAtPos(pos)
        x = c.left
        y = c.bottom
      }
      // Safari on macOS selects the word under a right-click before this event, and
      // ProseMirror would read it only at the next selectionchange, after the menu captured
      // the old selection: the menu then greyed out (docs-context-menu-ui.md)
      if (editor && !fromKeyboard)
        (editor.view as unknown as { domObserver: { flush(): void } }).domObserver.flush()
      const table = (e.target as HTMLElement).closest('table')
      const nested = table?.closest('.doc-nested-table')
      const isOuter = nested?.querySelector('table') === table
      const nestedTable =
        editor && nested ? (isOuter ? editor.view.posAtDOM(nested, 0, -1) : -1) : undefined
      let imageSrc: string | null = null
      let target = e.target as HTMLElement
      // Word behavior: right-clicking outside the selection moves the cursor there first (menu items act on the clicked block)
      if (editor && inBody) {
        // Right-clicking directly on an image / floating object selects it as a
        // node (Word shows Wrap Text / Position on a plain right-click), so the
        // context menu can offer wrap + z-order without a prior left-click.
        const at = fromKeyboard ? null : underPointer(editor.view, e)
        target = at?.target ?? target
        let protectedEl = target.closest(
          ".doc-protected[data-doc-protected='image'], .doc-protected.doc-img-float",
        ) as HTMLElement | null
        // behind-text pictures live under the text layer's hit box: when the
        // press hits no glyph, fall through to the picture painted below
        // (Word selects it there too)
        let runImg = target.closest('img.doc-inline-img')
        if (!protectedEl && !runImg && at) {
          const under = at.picture
          if (under?.matches('img')) runImg = under
          else if (under) protectedEl = under.closest('.doc-protected') as HTMLElement | null
        }
        const img = runImg ?? target.closest('img') ?? protectedEl?.querySelector('img')
        imageSrc = img?.getAttribute('src') || null
        let selectedNode = false
        // the picture in a line of text: selected like Word, and the same node the release of
        // the button selects (ProseMirror), so the menu's selection still holds afterwards
        const runPos = runImg ? runPicturePos(editor.view, runImg) : -1
        if (runPos !== -1) {
          editor.view.dispatch(
            editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, runPos)),
          )
          selectedNode = true
        }
        if (protectedEl) {
          const dom = editor.view.nodeDOM.bind(editor.view)
          let nodePos = -1
          editor.state.doc.descendants((node, pos) => {
            if (nodePos !== -1) return false
            if (node.type.name === 'docProtected' && dom(pos) === protectedEl) nodePos = pos
            return nodePos === -1
          })
          if (nodePos !== -1) {
            const tr = editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, nodePos))
            editor.view.dispatch(tr)
            selectedNode = true
          }
        }
        if (!selectedNode && at?.pos !== undefined) {
          pos = at.pos
          const { selection } = editor.state
          const { from, to } = selection
          // past the end of a line the "word" Safari on macOS selects is the paragraph break
          const onlyBreak =
            pos === from && to - from === 2 && !selection.$from.sameParent(selection.$to)
          if (pos < from || pos > to || onlyBreak) editor.commands.setTextSelection(pos)
        }
      }
      const anchorEl = target.closest('a[href]') as HTMLAnchorElement | null
      const tocLine = target.closest('.doc-toc-line') as HTMLElement | null
      const link = anchorEl
        ? { href: anchorEl.getAttribute('href') ?? '' }
        : tocLine
          ? {
              href: `#${tocLine.dataset.tocAnchor ?? ''}`,
              toc: true,
              tocTitle: tocLine.dataset.tocTitle ?? '',
            }
          : null
      // the menu answers the document and selection of this right-click, even when its code
      // arrives later (ContextMenuPanel.svelte)
      setCtxMenu({
        x,
        y,
        seq: ++panels.ctxSeq,
        pos,
        imageSrc,
        nestedTable,
        link,
        keyboard: fromKeyboard,
        state: editor?.state,
        spell,
      })
    }
  })

  // only the desktop app has its own spelling; the web keeps the browser's, so the module
  // stays out of Docs' first open there (desktop-spelling.ts)
  $effect(() => {
    if (!st.spellcheckActive || !st.doc || !appIpc()) return
    const page = untrack(() => options.root()?.querySelector<HTMLElement>('.page-wrap'))
    if (!page) return
    let stop: (() => void) | undefined
    let ended = false
    void import('./desktop-spelling').then(({ spellTargetFrom, startSpellMarks }) => {
      spellTarget = spellTargetFrom
      if (!ended) stop = startSpellMarks(page)
    })
    return () => {
      ended = true
      stop?.()
    }
  })

  const startGapHfEdit = (el: HTMLElement, shown?: HfView) => {
    if (st.readMode || file.isProtected || hfEditorRef.current) return
    const kind = el.dataset.hfKind as 'header' | 'footer' | undefined
    if (!kind) return
    const si = Number(el.dataset.hfSection ?? 0)
    const variant = shown ?? (el.dataset.hfVariant as HfView | undefined) ?? 'default'
    let pageIdx = Number(el.dataset.hfPageIdx ?? 0)
    const page = el.dataset.hfPage ?? '1'
    const resolved = hf.hfResolveAt(si, kind, variant)
    const place = () => [hf.hfSections.length, hf.hfSections[si]?.lastBlockIndex].join()
    const opened = place()
    const value = resolved.value ?? { text: '' }
    let host = el
    let saved = Array.from(el.childNodes)
    el.replaceChildren()
    el.classList.add('page-hf-editing')
    let committed = false
    const handle = mountHfEditor(el, {
      value,
      pageNo: page,
      pageTotal: String(st.pageInfo.total),
      spellcheck: st.spellcheckActive,
      onCommit: (next) => {
        committed = true
        // the assistant may have made a break above since the editor opened
        if (place() !== opened) return
        // the ribbon may have unlinked the section since then
        commitHfAtRef.current(si, kind, variant, next, resolved.owner)
      },
      onExit: () => {
        host.classList.remove('page-hf-editing')
        if (!committed) host.replaceChildren(...saved)
        if (hfEditorRef.current === handle) hfEditorRef.current = null
        setHfEditing(null)
      },
    })
    hfEditorRef.current = handle
    setHfEditing({ kind, section: si, variant, pageIdx, owner: resolved.owner })
    // a re-pagination (Link to Previous, distance, another strip's commit) rebuilds the
    // gap widgets: the open editor moves into the new element of a strip that shows the same
    // header, on its own page where that still does
    const selector = `.page-gap-hf.page-hf-${kind}[data-hf-section="${si}"][data-hf-variant="${variant}"]`
    const watch = () => {
      if (hfEditorRef.current !== handle) return
      if (!host.isConnected) {
        const strips = [...(options.root()?.querySelectorAll<HTMLElement>(selector) ?? [])]
        const next = strips.find((s) => s.dataset.hfPageIdx === String(pageIdx)) ?? strips[0]
        if (!next) {
          handle.exit()
          return
        }
        if (next.dataset.hfPageIdx !== String(pageIdx)) {
          pageIdx = Number(next.dataset.hfPageIdx)
          setHfEditing({ kind, section: si, variant, pageIdx, owner: resolved.owner })
        }
        saved = Array.from(next.childNodes)
        next.replaceChildren(handle.editor.view.dom)
        next.classList.add('page-hf-editing')
        host = next
        // detaching dropped the focus with the old widget
        handle.editor.view.focus()
      }
      requestAnimationFrame(watch)
    }
    requestAnimationFrame(watch)
  }

  const startGapHfEditRef = {
    get current() {
      return startGapHfEdit
    },
  }

  const commitHfAtRef = {
    get current() {
      return commitHfAt
    },
  }

  const firstPageNoText = $derived(
    formatPageNumber(hf.hfSections[0]?.pageNumberStart ?? 1, hf.hfSections[0]?.pageNumberFmt),
  )

  const lastPageNoText = $derived(st.lastPageNo?.text ?? String(st.pageInfo.total))

  const lastPageIdx = $derived(Math.max(0, st.pageInfo.total - 1))

  /** the first page's header and the last one's footer: the strips outside the page gaps */
  const isEdgeHf = (kind: 'header' | 'footer', pageIdx: number) =>
    pageIdx === (kind === 'header' ? 0 : lastPageIdx)

  const openHfEditor = (kind: 'header' | 'footer', pageIdx?: number, variant?: HfView) => {
    hfEditorRef.current?.exit()
    const el =
      pageIdx === undefined || isEdgeHf(kind, pageIdx)
        ? null
        : options
            .root()
            ?.querySelector<HTMLElement>(
              `.page-gap-hf.page-hf-${kind}[data-hf-page-idx="${pageIdx}"]`,
            )
    if (el) startGapHfEdit(el, variant)
    else setHfAreaEditRequest({ kind, nonce: Date.now() })
  }

  const toggleEvenOddHf = (on: boolean) => {
    hfEditorRef.current?.exit()
    late.withStoreUndo(() => {
      setEvenOddHf(on)
      setEvenOddHfDirty(true)
    })
    setStatus(on ? t('appEvenOddOn') : t('appEvenOddOff'))
  }

  // Insert › Picture in a header or footer: inline at the open strip's caret, an SVG as its
  // PNG form; the strip's own Undo takes it back (docs-shared-agent.md, Pictures)
  const addHfPicture = async () => {
    const strip = hfEditorRef.current
    if (!strip) return
    await withPlace(strip.editor, 'picture', async (insert) => {
      const attrs = await pickedPicture(await options.host.pickImage())
      if (attrs && hfEditorRef.current === strip)
        insert(() =>
          insertHfPicture(strip.editor, attrs.genImage as Parameters<typeof insertHfPicture>[1]),
        )
    })
  }

  const onHfAction = (action: HfAction) => {
    const cur = st.hfEditing
    const sub = hfEditorRef.current?.editor
    // the ribbon button took the focus; Word keeps the caret in the strip
    const refocus = () => {
      if (hfEditorRef.current) sub?.commands.focus()
    }
    // the switch gives the strip another text: its editor closes, and opens again on that one.
    // A strip between pages has its old text until the pages are laid out again, so the variant
    // is worked out here, and the open editor moves into the strip drawn then (startGapHfEdit)
    const reopen = () => {
      if (!cur) return
      flushSync()
      openHfEditor(cur.kind, cur.pageIdx, layout.pageHfVariant(cur.pageIdx))
    }
    // from the open strip, else for the page of the caret
    const { section, variant, pageIdx } = cur ?? layout.caretHf()
    switch (action.type) {
      case 'close':
        hfEditorRef.current?.exit()
        break
      case 'goto':
      case 'edit':
        openHfEditor(action.kind, pageIdx)
        break
      case 'remove':
        hfEditorRef.current?.exit()
        commitHfAt(section, action.kind, variant, { text: '' })
        break
      case 'pageNumber': {
        hfEditorRef.current?.exit()
        const { value, images } = hf.hfResolveAt(section, action.kind, variant)
        const next = hfWithPageNumber(value, images, action.align)
        commitHfAt(section, action.kind, variant, next)
        break
      }
      case 'pageNumberHere':
        if (sub) insertHfField(sub, 'PAGE')
        break
      case 'numPages':
        if (sub) insertHfField(sub, 'NUMPAGES')
        break
      case 'pageNumberFormat':
        sect.openPgNumModal()
        break
      case 'removePageNumbers':
        hfEditorRef.current?.exit()
        late.withStoreUndo(() => {
          for (const kind of ['header', 'footer'] as const) {
            const v = hf.hfValueAt(section, kind, variant)
            if (hfHasPageField(v)) commitHfAt(section, kind, variant, hfWithoutPageMarks(v!))
          }
        })
        break
      case 'field':
        if (sub) insertHfInstrField(sub, action.instr, sect.fieldValue(action.instr))
        break
      case 'picture':
        void addHfPicture()
        break
      case 'linkToPrevious':
        if (cur) void setHfLink(cur.section, cur.kind, cur.variant, action.on)
        if (!action.on) refocus()
        break
      case 'distance':
        setHfDistance(cur?.section ?? st.activeSection, action.kind, action.twips)
        // Enter commits while the box still has focus: hand it back to the strip now, as
        // a frame later it would take the next control. A commit on leaving the box (Tab,
        // a click) keeps focus where the user moved it.
        if (
          hfEditorRef.current &&
          sub &&
          sub.view.dom.ownerDocument.activeElement?.tagName === 'INPUT'
        )
          focusDocumentNow(sub)
        break
      case 'titlePg':
        hfEditorRef.current?.exit()
        late.withStoreUndo(() => toggleTitlePg(action.on))
        reopen()
        break
      case 'evenOddHf':
        toggleEvenOddHf(action.on)
        reopen()
        break
    }
  }

  const hfEditingInfo: HfEditingInfo | null = $derived(
    st.hfEditing
      ? {
          kind: st.hfEditing.kind,
          section: st.hfEditing.section,
          sectionCount: hf.hfSections.length,
          variant: st.hfEditing.variant,
          linked: hfLinkedAt(st.hfEditing.section, st.hfEditing.kind, st.hfEditing.variant),
          headerDistTwips:
            (hf.hfSections[st.hfEditing.section]?.settings ?? st.section)?.headerDist ?? 720,
          footerDistTwips:
            (hf.hfSections[st.hfEditing.section]?.settings ?? st.section)?.footerDist ?? 720,
          titlePg: st.titlePg,
          evenOddHf: st.evenOddHf,
        }
      : null,
  )

  const hfSectionLabel = (kind: 'header' | 'footer', si: number) =>
    hf.hfSections.length > 1
      ? t(kind === 'header' ? 'appHfHeaderSectionTag' : 'appHfFooterSectionTag', { n: si + 1 })
      : null

  const onDocDoubleClick = $derived.by(() => {
    void []
    return (e: DocumentMouseEvent) => {
      const target = e.target as HTMLElement
      if (!target.closest('.doc-page')) return
      const gap = target.closest('.page-gap-hf') as HTMLElement | null
      if (gap) startGapHfEditRef.current(gap)
    }
  })

  $effect(() => {
    void [editor]
    return untrack(() => (editor ? installSelectionBar(editor) : undefined))
  })

  $effect(() => {
    void [editor, st.status, exportHtml]
    return untrack(() => {
      return exposeOnWindow({
        __gladofficeDocs: {
          editor,
          getStatus: () => st.status,
          exportHtml: () => exportHtml(),
        },
      })
    })
  })

  return {
    get openLink() {
      return openLink
    },
    get onDocClick() {
      return onDocClick
    },
    onDocMouseDown,
    get onDocContextMenu() {
      return onDocContextMenu
    },
    get firstPageNoText() {
      return firstPageNoText
    },
    get lastPageNoText() {
      return lastPageNoText
    },
    get lastPageIdx() {
      return lastPageIdx
    },
    onHfAction,
    get hfEditingInfo() {
      return hfEditingInfo
    },
    hfSectionLabel,
    get onDocDoubleClick() {
      return onDocDoubleClick
    },
  }
}

export type DocumentEvents = ReturnType<typeof createDocumentEvents>
