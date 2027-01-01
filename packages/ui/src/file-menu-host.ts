// SPDX-License-Identifier: Apache-2.0
/** An editor that File › Open with offers for the document (`kind` is an editor kind). */
export interface FileMenuChoice {
  kind: string
  /** its name in the interface language */
  label: string
  /** the editor the document is open in now */
  current: boolean
}

/** A type of the Save As dialog's "Save as type" list, for the command search's entries. */
export interface SaveTypeChoice {
  /** the type's id (`SaveFormat.id`) */
  id: string
  /** its name as the dialog shows it, in the interface language */
  label: string
  /** the same name in English, matched too; left out when it is the same */
  labelEn?: string
}

/** What the shell offers in the File menu (docs/spec/shell.md, New and Open with). */
export interface FileMenuOffer {
  /** a GladOffice app hosts the page: New lists Ctrl+N, which a browser keeps */
  app: boolean
  /** New from template… (the editors with a template library) */
  fromTemplate: boolean
  /**
   * New from X… directly under New (docs/spec/shell.md, New and Open with): `asset`, New from
   * asset… (the SVG Vector editor's SVG assets; svg-editor.md); `imageLibrary`, New from
   * image library… (the Image editor's image library; image-editor.md)
   */
  newFrom?: 'asset' | 'imageLibrary'
  /** the editors of the document's format, when more than one opens it */
  openWith: FileMenuChoice[]
  /**
   * File › Version history… in the interface language, for a tab that saves its file
   * (docs/spec/version-history.md); the shell's word, so the File menu holds no string of it
   */
  versionHistory?: string
  /**
   * File › Save with note… in the interface language, after Save As…, for a document in a git
   * folder (docs/spec/git-folder.md, Save with note); the shell's word, as Version history…
   */
  saveWithNote?: string
  /**
   * File › Open folder… in the interface language, directly under Open…: the desktop app only
   * (docs/spec/shell.md, New and Open with; gladdoc.md, Folder form)
   */
  openFolder?: string
  /**
   * File › Open from Google Drive…, after Open…, and Save to Google Drive…, after Save As…, in the
   * interface language: only where the shell has Google Drive (docs/spec/cloud-storage.md)
   */
  cloud?: { open: string; save: string }
  /**
   * The types Save As lists, for command search's "Save as <type>" entries
   * (docs/spec/command-search.md, Save as and export types); only where Save As asks for a type
   * (an editor that writes more than one)
   */
  saveTypes?: SaveTypeChoice[]
  /**
   * File › Inspect document… in the interface language, for a tab whose file is a Word, Excel
   * or PowerPoint package (docs/spec/office-hidden-data.md, Editors); the shell's dialog
   */
  inspectDocument?: string
  /** File › Publish as article…, for a document of Docs (docs/spec/site-content.md, 12) */
  publishArticle?: string
}

declare global {
  /**
   * The shell's offer to every File menu in this page, set by the shell and by an editor
   * frame's runtime; a File menu reads it as it opens. A page global rather than a shared
   * module, so no editor's first open downloads one more file (quality.md, Budgets).
   */
  var gladofficeFileMenu: FileMenuOffer | undefined
}
