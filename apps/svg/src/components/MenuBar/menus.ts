// SPDX-License-Identifier: Apache-2.0
// The Edit and View menus beside File (docs/spec/svg-editor.md, Menus): the shared menu bar's
// model, which MenuBar.svelte draws and the command search reads (src/command-search.ts).
import { normalizeLang, platformShortcuts } from '@gladoffice/i18n'
import { appIpc } from '@gladoffice/platform/desktop-window'
import type { MenuBarMenu, MenuBarRow } from '@gladoffice/ui/svelte/MenuBar.svelte'
import { msg } from '../../i18n'
import { withHandles } from '../../lazy-parts'
import type { Editor } from '../../store/editor.svelte'
import {
  arrangeSelection,
  canConvertSelectionToPath,
  canEditSelectedPaths,
  convertSelectionToPath,
  deleteSelection,
  duplicateSelection,
  groupSelection,
  selectAll,
  ungroupSelection,
} from '../../store/editor-actions'
import {
  copySelection,
  cutSelection,
  hasClipboardContent,
  pasteClipboard,
} from '../../store/clipboard'
import {
  canMakeClip,
  canMakeMask,
  canReleaseClip,
  canReleaseMask,
  makeClipSelection,
  makeMaskSelection,
  releaseClipSelection,
  releaseMaskSelection,
} from '../../store/clip-actions'
import { BOOLEAN_MODES, booleanSelection, canBooleanSelection } from '../../store/boolean-actions'
import { enterMode, viewModeOf } from '../../store/mode'
import { traceImage, traceTarget } from '../../store/trace-actions'
import { hasOwnScript, scriptPreviewHtml } from '../../io/svg-script'
import { openContentPreview } from '@gladoffice/ui/content-preview'

type MenuName = 'edit' | 'view'
type Translate = Editor['t']

/**
 * The menus with the strings of `tr`: the editor's, or English for the command search's
 * English names (src/command-search.ts). Each row's `data-command` is `svg.<menu>.<row>`.
 */
export function menusIn(editor: Editor, tr: Translate = editor.t): MenuBarMenu[] {
  // no Help menu: the shortcuts list is the zoom bar's button (editors.md, Keyboard shortcuts button)
  return (['edit', 'view'] as const).map((id) => ({
    id,
    label: tr(`menu.${id}`),
    entries: () =>
      actionsFor(editor, id, tr).map((entry) =>
        entry === 'separator' || !entry.shortcut
          ? entry
          : { ...entry, shortcut: platformShortcuts(entry.shortcut, normalizeLang(editor.locale)) },
      ),
  }))
}

// Called from the open popover only; undo, redo and paste read the stores
// directly and change together with the project it depends on.
function actionsFor(editor: Editor, menu: MenuName, tr: Translate): MenuBarRow[] {
  const row = (key: string, label = `menu.${key}`) => ({ label: tr(label), command: `svg.${key}` })
  const selectedIds = editor.selection.selectedIds
  const project = editor.document.project
  const mode = viewModeOf(editor)
  const hasSelection = selectedIds.length > 0
  switch (menu) {
    case 'edit':
      return [
        {
          ...row('edit.undo'),
          shortcut: tr('shortcuts.keys.undo'),
          disabled: !editor.document.canUndo(),
          run: () => editor.document.undo(),
        },
        {
          ...row('edit.redo'),
          shortcut: tr('shortcuts.keys.redo'),
          disabled: !editor.document.canRedo(),
          run: () => editor.document.redo(),
        },
        'separator',
        {
          ...row('edit.cut'),
          shortcut: tr('shortcuts.keys.cut'),
          disabled: !hasSelection,
          // the copy event marks the system clipboard
          run: () => {
            cutSelection(editor)
            document.execCommand('copy')
          },
        },
        {
          ...row('edit.copy'),
          shortcut: tr('shortcuts.keys.copy'),
          disabled: !hasSelection,
          run: () => {
            copySelection(editor)
            document.execCommand('copy')
          },
        },
        {
          ...row('edit.paste'),
          shortcut: tr('shortcuts.keys.paste'),
          disabled: !appIpc() && !hasClipboardContent(),
          run: async () => {
            const { pasteFromMenu } = await import('@gladoffice/ui/clipboard-target')
            const key = platformShortcuts('⌘V', normalizeLang(editor.locale))
            await pasteFromMenu(
              editor.keyTarget,
              () => pasteClipboard(editor),
              () => editor.showToast(msg('toast.pressToPaste', { key })),
            )
          },
        },
        {
          ...row('edit.duplicate'),
          shortcut: tr('shortcuts.keys.duplicate'),
          disabled: !hasSelection,
          run: () => duplicateSelection(editor),
        },
        {
          ...row('edit.delete'),
          shortcut: tr('shortcuts.keys.delete'),
          disabled: !hasSelection,
          danger: true,
          run: () => deleteSelection(editor),
        },
        {
          ...row('edit.selectAll'),
          shortcut: tr('shortcuts.keys.selectAll'),
          disabled: project.rootIds.length === 0,
          run: () => selectAll(editor),
        },
        'separator',
        {
          ...row('edit.group'),
          shortcut: tr('shortcuts.keys.group'),
          disabled: !hasSelection,
          run: () => groupSelection(editor),
        },
        {
          ...row('edit.ungroup'),
          shortcut: tr('shortcuts.keys.ungroup'),
          disabled: !selectedIds.some((id) => project.nodes[id]?.type === 'group'),
          run: () => ungroupSelection(editor),
        },
        {
          ...row('edit.makeClip'),
          disabled: !canMakeClip(editor),
          run: () => makeClipSelection(editor),
        },
        {
          ...row('edit.releaseClip'),
          disabled: !canReleaseClip(editor),
          run: () => releaseClipSelection(editor),
        },
        {
          ...row('edit.makeMask'),
          disabled: !canMakeMask(editor),
          run: () => makeMaskSelection(editor),
        },
        {
          ...row('edit.releaseMask'),
          disabled: !canReleaseMask(editor),
          run: () => releaseMaskSelection(editor),
        },
        'separator',
        {
          ...row('edit.bringForward'),
          shortcut: tr('shortcuts.keys.bringForward'),
          disabled: !hasSelection,
          run: () => arrangeSelection(editor, 'forward'),
        },
        {
          ...row('edit.sendBackward'),
          shortcut: tr('shortcuts.keys.sendBackward'),
          disabled: !hasSelection,
          run: () => arrangeSelection(editor, 'backward'),
        },
        {
          ...row('edit.bringToFront'),
          shortcut: tr('shortcuts.keys.bringToFront'),
          disabled: !hasSelection,
          run: () => arrangeSelection(editor, 'front'),
        },
        {
          ...row('edit.sendToBack'),
          shortcut: tr('shortcuts.keys.sendToBack'),
          disabled: !hasSelection,
          run: () => arrangeSelection(editor, 'back'),
        },
        'separator',
        {
          ...row('edit.convertToPath'),
          shortcut: tr('shortcuts.keys.convertToPath'),
          disabled: !canConvertSelectionToPath(editor),
          run: () => convertSelectionToPath(editor),
        },
        {
          ...row('edit.traceImage'),
          disabled: !traceTarget(editor),
          run: () => traceImage(editor),
        },
        {
          ...row('edit.reversePath'),
          disabled: !canEditSelectedPaths(editor),
          run: () => withHandles((kit) => kit.reverseSelectedPaths(editor)),
        },
        {
          ...row('edit.simplifyPath'),
          disabled: !canEditSelectedPaths(editor),
          run: () => withHandles((kit) => kit.simplifySelectedPaths(editor)),
        },
        'separator',
        ...BOOLEAN_MODES.map((mode) => ({
          ...row(`edit.${mode}`),
          disabled: !canBooleanSelection(editor),
          run: () => void booleanSelection(editor, mode),
        })),
      ]
    case 'view':
      return [
        {
          ...row('view.designMode'),
          // Shift+A toggles: shown once, on the mode it switches to
          shortcut: mode === 'animate' ? tr('shortcuts.keys.toggleMode') : undefined,
          checked: mode === 'design',
          run: () => enterMode(editor, 'design'),
        },
        {
          ...row('view.animateMode'),
          shortcut: mode === 'animate' ? undefined : tr('shortcuts.keys.toggleMode'),
          checked: mode === 'animate',
          run: () => enterMode(editor, 'animate'),
        },
        {
          ...row('view.codeMode'),
          checked: mode === 'code',
          run: () => enterMode(editor, 'code'),
        },
        'separator',
        {
          ...row('view.showBones', 'bones.showBones'),
          checkbox: true,
          checked: editor.view.showBones,
          disabled: Object.keys(project.bones ?? {}).length === 0,
          run: () => editor.view.setShowBones(!editor.view.showBones),
        },
        // Animate mode's view aids (svg-bones.md, Onion skin and motion paths)
        {
          ...row('view.onionSkin'),
          shortcut: tr('shortcuts.keys.onionSkin'),
          checkbox: true,
          checked: editor.view.onionSkin,
          disabled: mode !== 'animate',
          run: () => (editor.view.onionSkin = !editor.view.onionSkin),
        },
        {
          ...row('view.motionPaths'),
          checkbox: true,
          checked: editor.view.motionPaths,
          disabled: mode !== 'animate',
          run: () => (editor.view.motionPaths = !editor.view.motionPaths),
        },
        {
          ...row('view.snap'),
          checkbox: true,
          checked: editor.view.snap,
          run: () => editor.view.setSnap(!editor.view.snap),
        },
        'separator',
        {
          // the drawing's own scripts, on the content origin (svg-editor.md, Import safety)
          ...row('view.runScriptPreview'),
          disabled: !hasOwnScript(project),
          run: () =>
            void openContentPreview({
              page: 'svg-run',
              title: tr('menu.view.runScriptPreview'),
              closeLabel: tr('preview.close'),
              message: { html: scriptPreviewHtml(project) },
            }),
        },
        {
          // its motion as tracks, by the same rule (svg-record.md)
          ...row('view.recordScript'),
          disabled: !hasOwnScript(project),
          run: () => void import('../../record/frame').then((it) => it.recordOwnScript(editor)),
        },
      ]
  }
}
