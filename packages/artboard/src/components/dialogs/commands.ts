// SPDX-License-Identifier: Apache-2.0
// From the design editor (same author as GladOffice); see NOTICE.
import { editor, type AlignOp } from '../../store/editorStore.svelte'
import { createLine, createShape, createText } from '../../utils/factory'
import { autoAnimate, modeForKind } from '../../animation/auto'
import { resolveKind } from '../../export/html/kind'
import { canResize } from '../../data/presets'
import { canBulk } from '../../utils/bulk'
import { pageHeight } from '../../utils/pages'
import { isVideo } from '../../video/model'
import { createQrImage } from '../../utils/generated'
import { t } from '../../i18n'
import {
  copyStyleAction,
  deletePageWithUndo,
  deleteWithUndo,
  designScale,
  fitCanvas,
  insertElements,
  pasteStyleAction,
  resetDesignAction,
} from '../actions'
import { ui } from '../uiState.svelte'

/** A command in the palette. `label` is an English source string (translated at display). */
export interface Command {
  id: string
  label: string
  group: string
  shortcut?: string
  /** extra English search words */
  keywords?: string
  /** hidden when this returns false */
  when?: () => boolean
  run: () => void
}

const hasSelection = () => editor.selection.length > 0

function align(op: AlignOp) {
  return () => editor.alignSelection(op)
}

export function buildCommands(): Command[] {
  const k = designScale
  return [
    // ── insert
    {
      id: 'text',
      label: 'Add text',
      group: 'Insert',
      shortcut: 'T',
      keywords: 'type heading words',
      run: () => {
        const fontSize = Math.round(48 * k())
        insertElements(
          [
            createText({
              text: t('Add your text'),
              fontSize,
              width: Math.round(Math.min(editor.doc.width * 0.7, 640 * k())),
              height: Math.round(fontSize * 1.25),
            }),
          ],
          { edit: true },
        )
      },
    },
    {
      id: 'rect',
      label: 'Add rectangle',
      group: 'Insert',
      shortcut: 'R',
      keywords: 'shape square box',
      run: () => {
        const size = Math.round(280 * k())
        insertElements([createShape({ shapeId: 'rect', width: size, height: size })])
      },
    },
    {
      id: 'circle',
      label: 'Add circle',
      group: 'Insert',
      shortcut: 'C',
      keywords: 'shape ellipse round',
      run: () => {
        const size = Math.round(280 * k())
        insertElements([createShape({ shapeId: 'circle', width: size, height: size })])
      },
    },
    {
      id: 'line',
      label: 'Add line',
      group: 'Insert',
      shortcut: 'L',
      keywords: 'divider rule arrow',
      run: () => insertElements([createLine({ width: Math.round(360 * k()) })]),
    },
    {
      id: 'qr',
      label: 'Add QR code',
      group: 'Insert',
      keywords: 'qr code link url scan',
      run: () => {
        const size = Math.round(240 * k())
        insertElements([
          createQrImage(
            { text: 'https://gladoffice.com', color: '#1f232d', background: '#ffffff' },
            { width: size, height: size },
          ),
        ])
      },
    },
    {
      id: 'icons',
      label: 'Browse icons',
      group: 'Insert',
      keywords: 'icon symbol pictogram graphic',
      run: () => (editor.activePanel = 'elements'),
    },
    {
      id: 'upload',
      label: 'Upload images',
      group: 'Insert',
      keywords: 'photo picture image file',
      run: () => (editor.activePanel = 'uploads'),
    },
    {
      id: 'templates',
      label: 'Browse templates',
      group: 'Insert',
      keywords: 'layout design start',
      run: () => (editor.activePanel = 'templates'),
    },

    // ── design
    {
      id: 'export',
      label: 'Export…',
      group: 'Design',
      keywords: 'download png pdf jpg save',
      run: () => (ui.dialog = 'export'),
    },
    {
      id: 'resize',
      label: 'Resize design…',
      group: 'Design',
      keywords: 'size format magic copies',
      when: () => canResize(resolveKind(editor.doc)),
      run: () => (ui.dialog = 'resize'),
    },
    {
      id: 'present',
      label: 'Present',
      group: 'Design',
      shortcut: 'Ctrl+Alt+P',
      keywords: 'slideshow fullscreen play',
      when: () => !isVideo(editor.doc),
      run: () => (ui.presenting = true),
    },
    // a video plays full screen, not as a slide show (docs/spec/video.md, 2)
    {
      id: 'play-full-screen',
      label: 'Play full screen',
      group: 'Design',
      shortcut: 'Ctrl+Alt+P',
      keywords: 'present fullscreen play video',
      when: () => isVideo(editor.doc),
      run: () => (ui.presenting = true),
    },
    {
      id: 'custom-shows',
      label: 'Custom slide show…',
      group: 'Design',
      keywords: 'slideshow custom shows present',
      run: () => (ui.dialog = 'custom-shows'),
    },
    {
      id: 'bulk',
      label: 'Bulk create from spreadsheet…',
      group: 'Design',
      keywords: 'csv data merge certificates badges',
      when: () => canBulk(resolveKind(editor.doc)),
      run: () => (ui.dialog = 'bulk'),
    },
    {
      id: 'animate',
      label: 'Animate…',
      group: 'Design',
      keywords: 'animation entrance fly fade transition',
      run: () => (editor.activePanel = 'animate'),
    },
    {
      id: 'autoanimate',
      label: 'Auto-animate all pages',
      group: 'Design',
      keywords: 'animation entrance magic',
      run: () =>
        editor.mapDocument((d) => {
          d.pages = d.pages.map((p, i) =>
            autoAnimate(
              p,
              modeForKind(resolveKind(d)),
              { width: d.width, height: pageHeight(d, p) },
              i,
              d.pages[i - 1],
            ),
          )
        }),
    },
    {
      id: 'layers',
      label: 'Show layers',
      group: 'Design',
      keywords: 'order stack',
      run: () => (editor.activePanel = 'layers'),
    },
    {
      id: 'shortcuts',
      label: 'Keyboard shortcuts',
      group: 'Design',
      shortcut: '?',
      keywords: 'keys help',
      run: () => (ui.dialog = 'shortcuts'),
    },

    // ── edit
    { id: 'undo', label: 'Undo', group: 'Edit', shortcut: 'Ctrl+Z', run: () => editor.undo() },
    {
      id: 'redo',
      label: 'Redo',
      group: 'Edit',
      shortcut: 'Ctrl+Shift+Z',
      run: () => editor.redo(),
    },
    {
      id: 'all',
      label: 'Select all',
      group: 'Edit',
      shortcut: 'Ctrl+A',
      run: () => editor.selectAll(),
    },
    {
      id: 'dup',
      label: 'Duplicate',
      group: 'Edit',
      shortcut: 'Ctrl+D',
      when: hasSelection,
      run: () => editor.duplicateSelection(),
    },
    {
      id: 'del',
      label: 'Delete',
      group: 'Edit',
      shortcut: 'Del',
      when: hasSelection,
      keywords: 'remove',
      run: () => deleteWithUndo(editor.selection),
    },
    {
      id: 'copystyle',
      label: 'Copy style',
      group: 'Edit',
      shortcut: 'Ctrl+Alt+C',
      when: hasSelection,
      keywords: 'format painter',
      run: copyStyleAction,
    },
    {
      id: 'pastestyle',
      label: 'Paste style',
      group: 'Edit',
      shortcut: 'Ctrl+Alt+V',
      when: () => hasSelection() && !!editor.copiedStyle,
      keywords: 'format painter',
      run: pasteStyleAction,
    },
    {
      id: 'resetdesign',
      label: 'Reset design',
      group: 'Edit',
      when: () => editor.canResetDesign,
      keywords: 'design items colour fonts custom',
      run: resetDesignAction,
    },
    {
      id: 'group',
      label: 'Group',
      group: 'Edit',
      shortcut: 'Ctrl+G',
      when: () => editor.selection.length > 1,
      run: () => editor.groupSelection(),
    },
    {
      id: 'ungroup',
      label: 'Ungroup',
      group: 'Edit',
      shortcut: 'Ctrl+Shift+G',
      when: hasSelection,
      run: () => editor.ungroupSelection(),
    },
    {
      id: 'lock',
      label: 'Lock',
      group: 'Edit',
      when: hasSelection,
      run: () => editor.updateElements(editor.selection, { locked: true }),
    },
    {
      id: 'unlock',
      label: 'Unlock',
      group: 'Edit',
      when: hasSelection,
      run: () => editor.updateElements(editor.selection, { locked: false }),
    },

    // ── arrange
    {
      id: 'front',
      label: 'Bring to front',
      group: 'Arrange',
      shortcut: 'Ctrl+Shift+]',
      when: hasSelection,
      run: () => editor.reorderElements(editor.selection, 'front'),
    },
    {
      id: 'back',
      label: 'Send to back',
      group: 'Arrange',
      shortcut: 'Ctrl+Shift+[',
      when: hasSelection,
      run: () => editor.reorderElements(editor.selection, 'back'),
    },
    { id: 'al', label: 'Align left', group: 'Arrange', when: hasSelection, run: align('left') },
    {
      id: 'ac',
      label: 'Align center',
      group: 'Arrange',
      when: hasSelection,
      run: align('centerH'),
    },
    { id: 'ar', label: 'Align right', group: 'Arrange', when: hasSelection, run: align('right') },
    { id: 'at', label: 'Align top', group: 'Arrange', when: hasSelection, run: align('top') },
    {
      id: 'am',
      label: 'Align middle',
      group: 'Arrange',
      when: hasSelection,
      run: align('centerV'),
    },
    { id: 'ab', label: 'Align bottom', group: 'Arrange', when: hasSelection, run: align('bottom') },
    {
      id: 'dh',
      label: 'Distribute horizontally',
      group: 'Arrange',
      when: () => editor.selection.length > 2,
      run: () => editor.distributeSelection('h'),
    },
    {
      id: 'dv',
      label: 'Distribute vertically',
      group: 'Arrange',
      when: () => editor.selection.length > 2,
      run: () => editor.distributeSelection('v'),
    },

    // ── pages
    { id: 'addpage', label: 'Add page', group: 'Pages', run: () => editor.addPage() },
    {
      id: 'duppage',
      label: 'Duplicate page',
      group: 'Pages',
      run: () => editor.duplicatePage(editor.pageIndex),
    },
    {
      id: 'delpage',
      label: 'Delete page',
      group: 'Pages',
      when: () => editor.doc.pages.length > 1,
      run: () => deletePageWithUndo(editor.pageIndex),
    },
    {
      id: 'next',
      label: 'Next page',
      group: 'Pages',
      when: () => editor.pageIndex < editor.doc.pages.length - 1,
      run: () => editor.setPageIndex(editor.pageIndex + 1),
    },
    {
      id: 'prev',
      label: 'Previous page',
      group: 'Pages',
      when: () => editor.pageIndex > 0,
      run: () => editor.setPageIndex(editor.pageIndex - 1),
    },
    {
      id: 'strip',
      label: 'Show or hide the page strip',
      group: 'Pages',
      keywords: 'thumbnails filmstrip',
      // a deck on a wide window has a slide rail instead (StatusBar, Editor.svelte)
      run: () =>
        ui.toggleStrip(
          resolveKind(editor.doc) === 'deck' && window.innerWidth >= 640,
          isVideo(editor.doc),
        ),
    },

    // ── view
    {
      id: 'zin',
      label: 'Zoom in',
      group: 'View',
      shortcut: 'Ctrl+=',
      run: () => editor.zoomBy(1.25),
    },
    {
      id: 'zout',
      label: 'Zoom out',
      group: 'View',
      shortcut: 'Ctrl+-',
      run: () => editor.zoomBy(1 / 1.25),
    },
    {
      id: 'fit',
      label: 'Fit width & height',
      group: 'View',
      shortcut: 'Ctrl+0',
      run: () => fitCanvas('page'),
    },
    {
      id: 'fitw',
      label: 'Fit width',
      group: 'View',
      shortcut: 'Ctrl+Alt+0',
      run: () => fitCanvas('width'),
    },
    {
      id: 'z100',
      label: 'Reset zoom to 100%',
      group: 'View',
      shortcut: 'Ctrl+Alt+1',
      run: () => editor.zoomTo(1),
    },
  ]
}

/** Case-insensitive all-words match against translated + English text. */
export function matchCommand(c: Command, query: string, translate: (s: string) => string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  const hay =
    `${translate(c.label)} ${c.label} ${translate(c.group)} ${c.keywords ?? ''}`.toLowerCase()
  return q.split(/\s+/).every((w) => hay.includes(w))
}
