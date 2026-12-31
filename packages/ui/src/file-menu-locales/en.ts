// SPDX-License-Identifier: Apache-2.0
// Taken from the Docs ribbon dictionaries (Undo and Redo from the Sheets ones), so every
// editor's File menu and quick access read the same in all 21 languages.
export default {
  file: 'File',
  /** File › New, New from template… and Open with (docs/spec/shell.md, New and Open with) */
  new: 'New',
  newFromTemplate: 'New from template…',
  /** New from asset… (the SVG Vector editor's SVG assets; docs/spec/svg-editor.md) */
  newFromAsset: 'New from asset…',
  /** New from image library… (the Image editor's image library; docs/spec/image-editor.md) */
  newFromImageLibrary: 'New from image library…',
  open: 'Open…',
  openWith: 'Open with',
  save: 'Save',
  saveAs: 'Save As…',
  /** File › Rename… (docs/spec/shell.md, Header › Tabs › Names) */
  rename: 'Rename…',
  /** Quick access (docs/spec/shell.md, Quick access) */
  undo: 'Undo',
  redo: 'Redo',
}

export type FileMenuStrings = Record<keyof (typeof import('./en'))['default'], string>
