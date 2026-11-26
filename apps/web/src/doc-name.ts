// SPDX-License-Identifier: Apache-2.0
// One name per document: the tab's (docs/spec/shell.md, Header › Tabs › Names). Pure
// helpers for renaming, the copy's name, the saved file's name and the page title.
import type { DesignBlank, EditorKind } from '@gladoffice/platform'
import type { ShellKey } from './i18n/en'
import { editors, fileKind, homeCategories, tileKind } from './file-kind'

/** a file name's extension, lower case, without the dot; '' when it has none */
function extensionOf(name: string): string {
  const match = /\.([A-Za-z0-9]{1,8})$/.exec(name)
  return match && match.index > 0 ? match[1]!.toLowerCase() : ''
}

/** the name without its extension when it is a file's name (`named`) */
export function stemOf(name: string, named: boolean): string {
  const extension = named ? extensionOf(name) : ''
  return extension ? name.slice(0, -extension.length - 1) : name
}

/**
 * The tab's new name from what the user typed: undefined when it is empty or blank. A
 * file's name keeps its extension: a typed name without it, or with another one, gets
 * the file's own added.
 */
export function renamedTitle(current: string, input: string, named: boolean): string | undefined {
  const name = input.trim()
  if (!name) return undefined
  const extension = named ? extensionOf(current) : ''
  if (!extension || extensionOf(name) === extension) return name
  return `${name}.${current.slice(-extension.length)}`
}

/**
 * The file name a capture is saved under after the user named the tab: the tab's name
 * with the captured file's extension (which a Save As in another format chose).
 */
export function fileNameFor(title: string, captured: string, named: boolean): string {
  const extension = extensionOf(captured)
  if (!extension) return title
  const stem =
    extensionOf(title) === extension ? title.slice(0, -extension.length - 1) : stemOf(title, named)
  return `${stem}${captured.slice(-extension.length - 1)}`
}

/** the longest name a first save suggests (docs/spec/shell.md, First save suggests…) */
const SUGGESTED_LENGTH = 60

/**
 * The name a still-untitled document's first save suggests from its first page's title:
 * on one line, without characters a file name cannot hold, at most 60 characters (cut at
 * a word where it can be), never ending in a dot or a space. '' when nothing is left.
 */
export function firstSaveStem(text: string): string {
  // eslint-disable-next-line no-control-regex
  const clean = text.replace(/[/\\?%*:|"<>\u0000-\u001f\u007f]/g, ' ')
  const line = clean.replace(/\s+/g, ' ').trim()
  const chars = Array.from(line)
  if (chars.length <= SUGGESTED_LENGTH) return line.replace(/[. ]+$/, '')
  const cut = chars.slice(0, SUGGESTED_LENGTH).join('')
  const space = cut.lastIndexOf(' ')
  return (space > 0 ? cut.slice(0, space) : cut).replace(/[. ]+$/, '')
}

/** "Report (copy).docx": a copy's name, the extension kept at the end */
export function copyTitle(title: string, named: boolean, copy: (name: string) => string): string {
  const stem = stemOf(title, named)
  return `${copy(stem)}${title.slice(stem.length)}`
}

/** the kind of document a tab holds, as the page title and the tab's tooltip name it */
export function kindKey(kind: EditorKind, docKind?: DesignBlank['kind']): ShellKey {
  const tile = tileKind(kind, docKind)
  if (tile === 'web') return docKind === 'app' ? 'kind_app' : 'kind_site'
  if (tile === 'code') return 'kind_code'
  if (tile === 'music') return 'homeMusic'
  return `label_${tile}`
}

/**
 * The tab's name for a new document a caller named (`document_new`'s `name`,
 * docs/spec/agent-rpc.md): Code & Text keeps the whole name, whose extension picks the
 * syntax and the Save name; another kind drops its own extension, which Save adds back.
 * Undefined when another editor opens a file of that name.
 */
export function newDocumentTitle(
  category: (typeof homeCategories)[number]['id'],
  name: string,
): string | undefined {
  const kind = homeCategories.find((entry) => entry.id === category)!.kind
  const extension = extensionOf(name)
  const own = !!extension && editors[kind].extensions.includes(extension)
  const owner = fileKind(name)
  if (!own && owner && owner !== kind) return undefined
  return own && kind !== 'code' ? name.slice(0, -extension.length - 1) : name
}

/** "• Report.docx · GladOffice Document": the browser's title for a tab */
export function pageTitle(name: string, dirty: boolean, kind: string): string {
  return `${dirty ? '• ' : ''}${name} · GladOffice ${kind}`
}

/** "Report.docx — Saved — Document": the tab's tooltip */
export function tabTooltip(name: string, status: string, kind: string): string {
  return `${name} — ${status} — ${kind}`
}
