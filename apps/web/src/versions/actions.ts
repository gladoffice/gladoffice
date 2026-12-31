// SPDX-License-Identifier: Apache-2.0
// Version history's Preview, Restore and Compare (docs/spec/version-history.md, The dialog).
import type { OfficeFile } from '@gladoffice/platform'
import { type Tab, moveTab, workspace } from '../lib/workspace/state.svelte'
import { createTab, reopenUnsaved } from '../lib/workspace/tabs'
import { copyTitle } from '../doc-name'
import { t } from '../i18n/runtime.svelte'
import '../i18n/en-late'
import { type VersionEntry, versionStore } from './store'

const extensionOf = (name: string) => /\.([^./\\]+)$/.exec(name)?.[1]?.toLowerCase() ?? ''

/**
 * A version the tab's file can take: the same format as the file now, and, for a browser
 * version (it names its file), a version of this file. A git version (git folder) has no
 * file id: its history is the tab's own file's. Never in a window where the file is read-only:
 * the editing window's recovery copy would be replaced (shell.md, Same file in several windows).
 */
export const canRestore = (
  tab: Tab,
  entry: Pick<VersionEntry, 'name'> & Partial<Pick<VersionEntry, 'fileId'>>,
): boolean =>
  !!tab.file &&
  !tab.openElsewhere &&
  (entry.fileId === undefined || entry.fileId === tab.file.id) &&
  extensionOf(entry.name) === extensionOf(tab.file.name)

/** the tab's editor compares a file of this version's format; `*`: any (Code & Text) */
export const canCompare = (tab: Tab, entry: Pick<VersionEntry, 'name'>): boolean =>
  !!tab.compareExtensions?.some((ext) => ext === '*' || ext === extensionOf(entry.name))

async function read(entry: VersionEntry): Promise<OfficeFile> {
  const file = await versionStore().read(entry)
  if (!file) throw new Error(t('versionMissing'))
  return file
}

/**
 * Preview: the version in a new tab beside, named "name (time)", with no file behind it, as
 * Duplicate opens a copy: no recent file, and its first save asks where.
 */
export async function previewVersion(tab: Tab, entry: VersionEntry, time: string): Promise<Tab> {
  return previewFile(tab, await read(entry), time)
}

/** Preview of a version's file however it was read (a git folder's, read-only: git-folder.md). */
export function previewFile(tab: Tab, file: OfficeFile, time: string, readOnly = false): Tab {
  const title = copyTitle(file.name, true, (name) => t('versionCopyName', { name, time }))
  const copy = createTab(tab.kind, { ...file, id: crypto.randomUUID(), name: title })
  copy.title = title
  copy.named = true
  copy.renamed = true
  copy.seedFromFile()
  copy.docKind = tab.docKind
  copy.readOnly = readOnly
  moveTab(copy, workspace.tabs.indexOf(tab) + 1)
  return copy
}

/**
 * Restore: the tab reopens in its place on the version (asking about unsaved changes first,
 * as closing does), keeps its file, name and pending Save As, and is unsaved until the user
 * saves.
 */
export async function restoreVersion(
  tab: Tab,
  entry: VersionEntry,
  signal?: AbortSignal,
): Promise<Tab | undefined> {
  const canClose = () => !signal?.aborted && !tab.closed && canRestore(tab, entry)
  if (!canClose()) return
  const file = await read(entry)
  if (!canClose()) return
  return reopenUnsaved(tab, file, { canClose })
}

/** Compare with current: the editor's own compare, given the version (Docs, PDF). */
export async function compareVersion(tab: Tab, entry: VersionEntry): Promise<void> {
  if (!canCompare(tab, entry)) return
  tab.send({ type: 'compare', file: await read(entry) })
}

/** Compare with current for a version's file however it was read (git-folder.md). */
export function compareFile(tab: Tab, file: OfficeFile): void {
  if (canCompare(tab, file)) tab.send({ type: 'compare', file })
}
