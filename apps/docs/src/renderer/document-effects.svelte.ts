// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { untrack } from 'svelte'
import { IS_MAC } from '@gladoffice/i18n'
import { letterKey } from '@gladoffice/ui/letter-key'
import { shortcutCode } from '@gladoffice/docs-core/commands'
import { captureDocumentSaveSnapshot } from './document-save-snapshot'
import { applyParagraphStyle } from './style-actions'
import { setParaAttrs, clearParagraphFormatting } from './paragraph-actions'
import { toggleAllFieldCodes } from '@gladoffice/docs-core/editor/field-codes'
import { clearFormatting } from '@gladoffice/docs-core/editor/caret-marks'
import { applyCase, nextCaseMode, selectionText } from '@gladoffice/docs-core/editor/case-transform'
import { stepParagraphIndent } from '@gladoffice/docs-core/editor/indent'
import { getActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import { setSelectionAlign } from '@gladoffice/docs-core/editor/direction'
import { createSettingsEditReporter } from './settings-edits'
import { pasteCode } from './paste-queue'
import type { DocumentState } from './document-state.svelte'
import type { DocumentPanels } from './document-panels.svelte'
import type { DocumentEditor } from './document-editor.svelte'
import type { DocumentFile } from './document-file.svelte'
import type { DocumentSections } from './document-sections.svelte'
import type { DocumentActions } from './document-actions.svelte'
import type { createDocumentLifecycle } from './document-lifecycle.svelte'
import type { DocumentStylesAgent } from './document-styles-agent.svelte'

/**
 * The controller's window-level effects, created where they stood in
 * createDocumentController: settings edits reported for the recovery copy, the host's
 * ready signal, the keyboard shortcuts and the inline-math edit request.
 */
export function createDocumentEffects(
  st: DocumentState,
  panels: DocumentPanels,
  ed: DocumentEditor,
  file: DocumentFile,
  sect: DocumentSections,
  actions: DocumentActions,
  life: ReturnType<typeof createDocumentLifecycle>,
  late: {
    readonly agent: DocumentStylesAgent
    readonly ribbonStylesRef: DocumentStylesAgent['ribbonStylesRef']
  },
): void {
  const {
    host,
    ownsKeyboardEvent,
    setShowMarks,
    setShowFind,
    setFindFocusInput,
    setFindFocusReplace,
    setFindFocusGoTo,
  } = st
  const {
    ribbonActionsRef,
    setShowComments,
    setTrackChanges,
    setShowLinkModal,
    setEqEditTarget,
    setShowFontDialog,
    setShowParaDialog,
  } = panels
  const { editor } = ed
  const { fileCtxRef } = file
  const { startNewComment } = actions
  // each settings change outside the body text is an edit for the shell's recovery copy
  const reportSettingsEdit = createSettingsEditReporter((names) =>
    host.changed(`settings: ${names}`),
  )
  $effect(() => {
    const { owner, values } = captureDocumentSaveSnapshot(fileCtxRef.current)
    const dirty = life.hasUnsavedChanges
    untrack(() => reportSettingsEdit(owner, values, dirty))
  })

  $effect(() => {
    void [editor, st.doc, st.docLoading]
    return untrack(() => {
      if (!editor || !st.doc || st.docLoading) return
      return host.ready()
    })
  })

  // the idle fetch only downloads: with the code run too, only a paste in the first seconds waits
  let warmed = false
  $effect(() => {
    if (warmed || !st.doc || st.docLoading) return
    warmed = true
    const warm = () => void pasteCode.load()
    if (typeof requestIdleCallback === 'function') requestIdleCallback(warm, { timeout: 3000 })
    else setTimeout(warm, 200)
  })

  $effect(() => {
    void [
      editor,
      st.doc,
      sect.updateFields,
      life.openStats,
      startNewComment,
      actions.insertNote,
      sect.insertField,
      life.runAiProofread,
      file.trackChangesForced,
    ]
    return untrack(() => {
      // editing shortcuts only fire when focus is in an editor surface (main
      // ProseMirror, textbox sub-editor, in-place table cell) or nowhere at all —
      // never while typing in the find box, AI input or other form fields
      const focusInEditor = () => {
        const el = document.activeElement
        if (!el || el === document.body) return true
        return !!(el as HTMLElement).closest('.ProseMirror, td[contenteditable]')
      }
      // Dialog shortcuts run before ProseMirror's platform editing keymap.
      const dialogShortcut = (e: KeyboardEvent) => {
        if (
          !ownsKeyboardEvent(e) ||
          !st.doc ||
          !editor?.isEditable ||
          !focusInEditor() ||
          !(e.metaKey || e.ctrlKey) ||
          e.shiftKey
        )
          return
        const key = letterKey(e)
        const open =
          !e.altKey && key === 'd'
            ? () => setShowFontDialog(true)
            : e.altKey && key === 'm'
              ? () => setShowParaDialog(true)
              : !e.altKey && key === 'k'
                ? () => setShowLinkModal(true)
                : null
        if (!open) return
        e.preventDefault()
        e.stopPropagation()
        open()
      }
      const handler = (e: KeyboardEvent) => {
        if (!ownsKeyboardEvent(e)) return
        const canEdit = !!editor?.isEditable && focusInEditor()
        const key = letterKey(e)
        const code = shortcutCode(e)
        // Read mode hides the panel: the browser's own search finds there. Ctrl+Alt+F is
        // Insert Footnote
        if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && key === 'f' && !st.readMode) {
          e.preventDefault()
          if (st.doc) {
            // bump even when the panel is already open: focus returns to the find box
            setShowFind(true)
            setFindFocusInput((n) => n + 1)
          }
        }
        // Word's replace: Ctrl+H everywhere (macOS Cmd+H is the system hide role,
        // which never reaches the renderer, so this branch is Ctrl+H there too)
        if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && key === 'h') {
          e.preventDefault()
          if (st.doc && !st.readMode) {
            setShowFind(true)
            setFindFocusReplace((n) => n + 1)
          }
        }
        // Go To: ⌥⌘G on the Mac (Word for Mac), Ctrl+G elsewhere (⇧⌘G stays Word Count)
        if (
          (e.metaKey || e.ctrlKey) &&
          !e.shiftKey &&
          e.altKey === IS_MAC &&
          key === 'g' &&
          st.doc &&
          !st.readMode
        ) {
          e.preventDefault()
          setShowFind(true)
          setFindFocusGoTo((n) => n + 1)
        }
        if (e.key === 'F9' && e.altKey && st.doc && editor) {
          e.preventDefault()
          toggleAllFieldCodes(editor.view)
        } else if (e.key === 'F9' && st.doc && editor?.isEditable) {
          e.preventDefault()
          sect.updateFields()
        }
        // Word alignment shortcuts
        const ALIGN_KEYS: Record<string, 'left' | 'center' | 'right' | 'justify'> = {
          l: 'left',
          e: 'center',
          r: 'right',
          j: 'justify',
        }
        if (
          (e.metaKey || e.ctrlKey) &&
          !e.shiftKey &&
          !e.altKey &&
          key in ALIGN_KEYS &&
          editor &&
          canEdit
        ) {
          e.preventDefault()
          // route into a focused textbox sub-editor, like the ribbon does
          const target = getActiveSubEditor() ?? editor
          setSelectionAlign(target, ALIGN_KEYS[key])
        }
        // Word line-spacing shortcuts ⌘1 / ⌘2 / ⌘5; e.code because shifted-digit
        // layouts (AZERTY) make e.key unreliable
        const SPACING_KEYS: Record<string, number> = { Digit1: 1, Digit2: 2, Digit5: 1.5 }
        if (
          (e.metaKey || e.ctrlKey) &&
          !e.shiftKey &&
          !e.altKey &&
          e.code in SPACING_KEYS &&
          editor &&
          canEdit
        ) {
          e.preventDefault()
          const attrs = { lineSpacing: SPACING_KEYS[e.code], lineRule: null, lineRawTwips: null }
          setParaAttrs(getActiveSubEditor() ?? editor, attrs)
        }
        // Paragraph styles ⌥⌘0 Normal / ⌥⌘1..3 headings (Ctrl+Shift+N is taken by New Window)
        const STYLE_KEYS: Record<string, 'p' | 'h1' | 'h2' | 'h3'> = {
          Digit0: 'p',
          Digit1: 'h1',
          Digit2: 'h2',
          Digit3: 'h3',
        }
        if (
          (e.metaKey || e.ctrlKey) &&
          e.altKey &&
          !e.shiftKey &&
          e.code in STYLE_KEYS &&
          editor &&
          canEdit
        ) {
          e.preventDefault()
          // textboxes have no heading nodes — same gate as the ribbon style gallery
          if (!getActiveSubEditor())
            applyParagraphStyle(editor, STYLE_KEYS[e.code], late.ribbonStylesRef.current, (up) =>
              late.agent.upsertStyleDef(up),
            )
        }
        // Word grow/shrink font ⇧⌘. / ⇧⌘, — via the ribbon closure so bursts stay coalesced
        if (
          (e.metaKey || e.ctrlKey) &&
          e.shiftKey &&
          !e.altKey &&
          (code === 'Period' || code === 'Comma') &&
          editor &&
          canEdit
        ) {
          e.preventDefault()
          ribbonActionsRef.current.stepFontSize?.(code === 'Period' ? 1 : -1)
        }
        // Word's one-point nudge ⌘] / ⌘[
        if (
          (e.metaKey || e.ctrlKey) &&
          !e.shiftKey &&
          !e.altKey &&
          (code === 'BracketRight' || code === 'BracketLeft') &&
          editor &&
          canEdit
        ) {
          e.preventDefault()
          ribbonActionsRef.current.nudgeFontSize?.(code === 'BracketRight' ? 1 : -1)
        }
        // Superscript / subscript. Word's own ⌘= / ⇧⌘= collide with the zoom
        // accelerators for the "=" half only, so the unshifted pair is on ⌘. / ⌘,
        // (the same keys the shifted grow/shrink pair uses).
        const vertAlign = e.shiftKey
          ? code === 'Equal'
            ? 'superscript'
            : null
          : code === 'Period'
            ? 'superscript'
            : code === 'Comma'
              ? 'subscript'
              : null
        if ((e.metaKey || e.ctrlKey) && !e.altKey && vertAlign && editor && canEdit) {
          e.preventDefault()
          const target = getActiveSubEditor() ?? editor
          const current = target.getAttributes('docTextStyle').vertAlign
          target
            .chain()
            .focus()
            .setMark('docTextStyle', { vertAlign: current === vertAlign ? null : vertAlign })
            .run()
        }
        // Word's Shift+F3 case ring
        if (e.shiftKey && e.key === 'F3' && editor && canEdit) {
          e.preventDefault()
          const target = getActiveSubEditor() ?? editor
          applyCase(target, nextCaseMode(selectionText(target)), editor)
        }
        // Clear character formatting ⌃␣ (Word uses Ctrl+Space on both platforms)
        if (e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && e.code === 'Space' && canEdit) {
          e.preventDefault()
          const target = getActiveSubEditor() ?? editor
          if (target) clearFormatting(target)
        }
        // Indent ⌃M / outdent ⌃⇧M. Ctrl-only on both
        // platforms: ⌘M minimizes the window, and indenting a paragraph on the way
        // out would be a silent edit.
        if (e.ctrlKey && !e.metaKey && !e.altKey && key === 'm' && editor && canEdit) {
          e.preventDefault()
          if (!getActiveSubEditor()) stepParagraphIndent(editor, e.shiftKey ? -1 : 1)
        }
        // Clear paragraph formatting — Word's Ctrl+Q (⌘Q quits on macOS)
        if (e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && key === 'q' && canEdit) {
          e.preventDefault()
          if (editor && !getActiveSubEditor()) clearParagraphFormatting(editor)
        }
        // Formatting marks: ⌘8 in Word for Mac, Ctrl+Shift+8 on Windows
        if ((e.metaKey || e.ctrlKey) && !e.altKey && e.code === 'Digit8' && st.doc) {
          e.preventDefault()
          setShowMarks((v) => !v)
        }
        // Track changes ⇧⌘E; forced by an editing restriction it cannot be turned off
        if ((e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && key === 'e' && st.doc) {
          e.preventDefault()
          if (!file.trackChangesForced) setTrackChanges((v) => !v)
        }
        // Word count ⇧⌘G
        if ((e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && key === 'g' && st.doc) {
          e.preventDefault()
          life.openStats()
        }
        // New comment ⌥⌘A (Word for Mac; Windows Word's Ctrl+Alt+M stays on the
        // Paragraph dialog here)
        if ((e.metaKey || e.ctrlKey) && e.altKey && key === 'a' && st.doc && canEdit) {
          e.preventDefault()
          setShowComments(true)
          startNewComment()
        }
        // Footnote ⌥⌘F, endnote ⌥⌘E on the Mac / Ctrl+Alt+D on Windows. The
        // endnote key is platform-exclusive: ⌥⌘D belongs to the macOS Dock.
        if ((e.metaKey || e.ctrlKey) && e.altKey && st.doc && canEdit) {
          const endnoteKey = IS_MAC ? 'e' : 'd'
          const note = key === 'f' ? 'footnote' : key === endnoteKey ? 'endnote' : null
          if (note) {
            e.preventDefault()
            actions.insertNote(note)
          }
        }
        // Date / time fields ⌥⇧D / ⌥⇧T
        if (e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey && st.doc && canEdit) {
          const instr = key === 'd' ? 'DATE' : key === 't' ? 'TIME' : null
          if (instr) {
            e.preventDefault()
            sect.insertField(instr)
          }
        }
        // Proofread F7 (Word's spelling & grammar check)
        if (e.key === 'F7' && !e.shiftKey && st.doc && canEdit) {
          e.preventDefault()
          life.runAiProofread()
        }
      }
      window.addEventListener('keydown', dialogShortcut, true)
      window.addEventListener('keydown', handler)
      return () => {
        window.removeEventListener('keydown', dialogShortcut, true)
        window.removeEventListener('keydown', handler)
      }
    })
  })

  $effect(() => {
    void [editor, st.doc]
    return untrack(() => {
      const handler = (e: Event) => {
        const detail = (e as CustomEvent<{ pos: number; latex: string; kind?: 'inline' | 'block' }>)
          .detail
        if (editor && st.doc && detail) setEqEditTarget({ kind: 'inline', ...detail })
      }
      window.addEventListener('ai-docs-edit-inline-math', handler)
      return () => window.removeEventListener('ai-docs-edit-inline-math', handler)
    })
  })
}
