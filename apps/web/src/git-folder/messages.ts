// SPDX-License-Identifier: Apache-2.0
// The messages of git folders' versions (docs/spec/git-folder.md, Messages): generated, never
// asked for, one line, the same words whatever the interface language.
import { gstSheetName } from '@gladoffice/gladsheet/sniff'

/** A document's entries by name, as its package (or `''` for a single file) holds them. */
type Entries = ReadonlyMap<string, Uint8Array>

/** The longest AI instruction a message keeps, `…` included. */
const AI_MESSAGE_MAX = 72
/** Names a summary lists before "and N more". */
const NAMED = 3

const extension = (name: string) => /\.([^./\\]+)$/.exec(name)?.[1]?.toLowerCase() ?? ''
const text = (bytes: Uint8Array | undefined) => (bytes ? new TextDecoder().decode(bytes) : '')

/** "a, b, c and 2 more" */
function list(names: string[]): string {
  const shown = names.slice(0, NAMED).join(', ')
  return names.length > NAMED ? `${shown} and ${names.length - NAMED} more` : shown
}

const plural = (one: string, many: string, names: string[]) =>
  `${names.length === 1 ? one : many} ${list(names)}`

/** `.glad`: the pages by number in the document's order. */
function gladDetail(changed: string[], entries: Entries): string {
  let order: string[] = []
  try {
    const pages = (JSON.parse(text(entries.get('document.json'))) as { pages?: unknown }).pages
    if (Array.isArray(pages))
      order = pages.filter((page): page is string => typeof page === 'string')
  } catch {
    // a document.json that does not read names no pages
  }
  const numbers: number[] = []
  let removed = false
  for (const entry of changed) {
    const page = /^pages\/(.+)\.json$/.exec(entry)?.[1]
    if (page === undefined) continue
    const at = order.indexOf(page)
    if (at >= 0) numbers.push(at + 1)
    else removed = true
  }
  const parts: string[] = []
  if (numbers.length)
    parts.push(plural('page', 'pages', [...new Set(numbers)].sort((a, b) => a - b).map(String)))
  if (removed) parts.push('pages removed')
  if (!parts.length && changed.includes('document.json')) parts.push('document')
  return parts.join(', ')
}

/** `.gladsheet`: the sheets by name, a removed one by its name in the version before. */
function gladsheetDetail(changed: string[], entries: Entries, previous: Entries): string {
  const names = changed
    .filter((entry) => /^sheets\/[^/]+\.gst$/.test(entry))
    .map(
      (entry) =>
        gstSheetName(text(entries.get(entry))) ?? gstSheetName(text(previous.get(entry))) ?? entry,
    )
  return names.length ? plural('sheet', 'sheets', [...new Set(names)]) : ''
}

/** `.gladdoc`: the areas, in a fixed order. */
const DOC_AREAS: [string, (entry: string) => boolean][] = [
  ['text', (entry) => entry === 'text/document.gdt'],
  ['headers and footers', (entry) => entry.startsWith('text/')],
  ['comments', (entry) => entry.startsWith('comments/')],
  ['notes', (entry) => entry.startsWith('footnotes/') || entry.startsWith('endnotes/')],
  ['styles', (entry) => entry.startsWith('styles/')],
  ['lists', (entry) => entry.startsWith('numbering/')],
  ['pictures', (entry) => entry.startsWith('media/')],
  ['settings', () => true],
]

function gladdocDetail(changed: string[]): string {
  const areas = new Set<string>()
  for (const entry of changed) areas.add(DOC_AREAS.find(([, test]) => test(entry))![0])
  return list(DOC_AREAS.map(([area]) => area).filter((area) => areas.has(area)))
}

/**
 * What a save changed, in a few words: the pages, sheets or areas of a package from the
 * entries it changed (`changed`), the document's entries now (`entries`) and, for what it
 * removed, those of the version before (`previous`); '' for a single-file format or when
 * nothing is known. Only the entries `summaryEntries` names are needed.
 */
export function commitSummary(
  name: string,
  changed: readonly string[],
  entries: Entries,
  previous: Entries = new Map(),
): string {
  const names = [...changed]
  switch (extension(name)) {
    case 'glad':
      return gladDetail(names, entries)
    case 'gladsheet':
      return gladsheetDetail(names, entries, previous)
    case 'gladdoc':
      return gladdocDetail(names)
    default:
      return ''
  }
}

/**
 * The entries `commitSummary` reads, for reading no more of a version than it needs:
 * `document.json` of a `.glad`, the changed sheet files of a `.gladsheet`, none otherwise.
 */
export function summaryEntries(name: string, changed: readonly string[]): string[] {
  switch (extension(name)) {
    case 'glad':
      return ['document.json']
    case 'gladsheet':
      return changed.filter((entry) => /^sheets\/[^/]+\.gst$/.test(entry))
    default:
      return []
  }
}

/** `Save: report.gladdoc (pages 2, 5)`, or `Save: 3 files` for several documents. */
export function saveMessage(documents: readonly { name: string; detail?: string }[]): string {
  if (documents.length !== 1) return `Save: ${documents.length} files`
  const [{ name, detail }] = documents as [{ name: string; detail?: string }]
  return detail ? `Save: ${name} (${detail})` : `Save: ${name}`
}

/** `AI: <the instruction on one line, at most 72 characters with …>` */
export function aiMessage(instruction: string): string {
  const line = instruction.replace(/\s+/g, ' ').trim()
  const room = AI_MESSAGE_MAX - 'AI: '.length
  const chars = [...line]
  if (chars.length <= room) return `AI: ${line}`
  const cut = chars.slice(0, room - 1).join('')
  return `AI: ${cut.trimEnd()}…`
}

/**
 * An outside agent's edit (the bridge, MCP), which has no instruction of the user's:
 * `AI: <agent> (<tools>)`, shortened like any AI message.
 */
export function outsideAiMessage(agent: string, tools: readonly string[]): string {
  const names = [...new Set(tools)]
  return aiMessage(`${agent || 'outside agent'} (${list(names)})`)
}

/** The version in which a document's file became its folder; its content is the one before's. */
export const folderMessage = (name: string): string => `Keep ${name} as a folder`

/** `Restore to <date time> version`, the time as the interface shows it. */
export function restoreMessage(time: string): string {
  return `Restore to ${time} version`
}

/** Save with note: the note first, the generated message as git's body; no note, no change. */
export function withNote(note: string, message: string): string {
  const line = note.replace(/\s+/g, ' ').trim()
  return line ? `${line}\n\n${message}` : message
}
