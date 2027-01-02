// SPDX-License-Identifier: Apache-2.0
import { lazyPart } from '@gladoffice/ui/svelte/lazy-part'

/**
 * Docs' dialogs, each loaded when it first opens (editors.md, Docs, First open). The
 * idle preload fetches them for an open Docs tab (`onUseAfterOpen` of `kindBuild` in
 * apps/web/src/shell-registry.ts), so a first open finds them in the cache.
 */
export const docsDialogs = {
  contextMenu: lazyPart(() => import('./ContextMenu.svelte')),
  shortcuts: lazyPart(() => import('./Shortcuts.svelte')),
  insert: lazyPart(() => import('./InsertDialog.svelte')),
  field: lazyPart(() => import('./FieldDialog.svelte')),
  zoom: lazyPart(() => import('./Zoom.svelte')),
  equation: lazyPart(() => import('./InsertEquation.svelte')),
  imageViewer: lazyPart(() => import('./ImageViewer.svelte')),
  font: lazyPart(() => import('./FontDialog.svelte')),
  paragraph: lazyPart(() => import('./ParagraphDialog.svelte')),
  tableProperties: lazyPart(() => import('./TablePropertiesDialog.svelte')),
  tableCells: lazyPart(() => import('./TableCellsDialog.svelte')),
  defineBullet: lazyPart(() => import('./DefineBulletDialog.svelte')),
  defineNumberFormat: lazyPart(() => import('./DefineNumberFormatDialog.svelte')),
  defineMultilevel: lazyPart(() => import('./DefineMultilevelDialog.svelte')),
  setNumberingValue: lazyPart(() => import('./SetNumberingValueDialog.svelte')),
  adjustListIndents: lazyPart(() => import('./AdjustListIndentsDialog.svelte')),
  // not a dialog: the list dialogs' numbering actions, which load with them
  listActions: lazyPart(() => import('../renderer/numbering-dialog-actions')),
  prompt: lazyPart(() => import('./PromptModal.svelte')),
  pagePreview: lazyPart(() => import('./PagePreview.svelte')),
  print: lazyPart(() => import('./Print.svelte')),
  wordCount: lazyPart(() => import('./WordCount.svelte')),
  autoCorrect: lazyPart(() => import('./AutoCorrect.svelte')),
  preferences: lazyPart(() => import('./Preferences.svelte')),
  documentProperties: lazyPart(() => import('./DocumentProperties.svelte')),
  translate: lazyPart(() => import('./TranslateDialog.svelte')),
  mailMerge: lazyPart(() => import('./MailMergeDialog.svelte')),
  exportHtml: lazyPart(() => import('./ExportHtmlDialog.svelte')),
  protect: lazyPart(() => import('./ProtectDialog.svelte')),
  password: lazyPart(() => import('./PasswordDialog.svelte')),
  pageNumberFormat: lazyPart(() => import('./PageNumberFormat.svelte')),
  pasteSpecial: lazyPart(() => import('./PasteSpecial.svelte')),
  style: lazyPart(() => import('./StyleDialog.svelte')),
  crop: lazyPart(() => import('./CropDialog.svelte')),
  // the Layout and References tabs' dialogs, so a visit to the tab loads no Select
  margins: lazyPart(() => import('./MarginDialog.svelte')),
  paperSize: lazyPart(() => import('./PaperSizeDialog.svelte')),
  caption: lazyPart(() => import('./ReferencesCaptionDialog.svelte')),
  source: lazyPart(() => import('./ReferencesSourceDialog.svelte')),
  // the button beside a paste, listening once this arrives (just after the first paint)
  pasteOptions: lazyPart(() => import('./PasteOptions.svelte')),
  // the right-click menu of the style cards, in the same chunk and there as soon
  styleMenu: lazyPart(() => import('./StyleMenu.svelte')),
  // the ribbon font size's unit, drawn once this arrives (just after the first paint)
  unitBox: lazyPart(() => import('@gladoffice/ui/svelte/UnitBox.svelte')),
  // the ribbon font size's typed units (`16px`), loaded when the field takes the focus; the
  // same chunk as the unit box
  unitParser: lazyPart(() =>
    import('@gladoffice/ui/units').then((units) => ({ default: units.parseUnitValue })),
  ),
}

/** Load every dialog: for a host or a test that needs them all at once. */
export function loadDocsDialogs(): Promise<unknown> {
  return Promise.all(Object.values(docsDialogs).map((part) => part.load()))
}
