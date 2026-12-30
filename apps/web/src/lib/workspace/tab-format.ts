// SPDX-License-Identifier: Apache-2.0
/** Which Save As format a tab is in (docs/spec/shell.md, Save as type). */
import type { OfficeFile, SaveFormat } from '@gladoffice/platform'
import { storedMimetype } from '@gladoffice/platform/zip-head'
import { currentSaveFormat } from '../../save-intent'
import type { Tab } from './state.svelte'

/**
 * The format the tab's file is by its bytes: a package whose stored `mimetype` is a format's,
 * whatever its name (an Audio project named `Interview.wav`, a project folder named
 * `Interview`), so a name never makes a project count as a flat sound (docs/spec/shell.md,
 * Save as type).
 */
function formatByContent(formats: SaveFormat[], file: OfficeFile | undefined) {
  const mimetype = file?.bytes && storedMimetype(file.bytes)
  if (!mimetype) return undefined
  const matching = formats.filter((format) => format.mimeType === mimetype)
  return matching.find((format) => !!format.folder === (file.form === 'folder')) ?? matching[0]
}

/** The format the tab's own file is in, else the editor's first (default) one. */
function ownFormat(tab: Tab): SaveFormat | undefined {
  // what the file's bytes are comes before any name; an unsaved document is in the editor's
  // first (default) format; an editor that opened its file as a copy in another format
  // (Sheets' .xlsx of an .xls) names it; a seeded tab's is its seed's (a duplicated project)
  const file = tab.file ?? tab.seed
  return (
    tab.saveFormats &&
    (formatByContent(tab.saveFormats, file) ??
      currentSaveFormat(tab.saveFormats, tab.title, file?.form) ??
      currentSaveFormat(tab.saveFormats, file?.name, file?.form) ??
      tab.saveFormats[0])
  )
}

/**
 * The editor's project, once the tab's own format is only a copy of the document (a WAV whose
 * tab has a second track by now: `SaveFormat.export`), else undefined.
 */
export function outgrownFor(tab: Tab): SaveFormat | undefined {
  return ownFormat(tab)?.export && tab.saveFormats!.find((format) => format.project)
}

/** The tab's Save As format now: its file's, or the project that holds what its file cannot. */
export const currentTabFormat = (tab: Tab): SaveFormat | undefined =>
  outgrownFor(tab) ?? ownFormat(tab)
