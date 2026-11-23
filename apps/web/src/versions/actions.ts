// SPDX-License-Identifier: Apache-2.0
// Version history's Preview, Restore and Compare (docs/spec/version-history.md, The dialog).
import type { OfficeFile } from '@gladoffice/platform'
import { type Tab, moveTab, workspace } from '../lib/workspace/state.svelte'
import { createTab, reopenTab } from '../lib/workspace/tabs'
import { copyTitle } from '../doc-name'
import { t } from '../i18n/runtime.svelte'
import { type VersionEntry, versionStore } from './store'

const extensionOf = (name: string) => /\.([^./\\]+)$/.exec(name)?.[1]?.toLowerCase() ?? ''

/** a version the tab's file can take: the same format as the file now */
export const canRestore = (tab: Tab, entry: VersionEntry): boolean =>
  !!tab.file && extensionOf(entry.name) === extensionOf(tab.file.name)

/** the tab's editor compares a file of this version's format */
export const canCompare = (tab: Tab, entry: VersionEntry): boolean =>
  !!tab.compareExtensions?.includes(extensionOf(entry.name))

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
  const file = await read(entry)
  const title = copyTitle(entry.name, true, (name) => t('versionCopyName', { name, time }))
  const copy = createTab(tab.kind, { ...file, id: crypto.randomUUID(), name: title })
  copy.title = title
  copy.named = true
  copy.renamed = true
  copy.saveAsFirst = true
  copy.docKind = tab.docKind
  moveTab(copy, workspace.tabs.indexOf(tab) + 1)
  return copy
}

/**
 * Restore: the tab reopens in its place on the version (asking about unsaved changes first,
 * as closing does), keeps its file, name and pending Save As, and is unsaved until the user
 * saves.
 */
export async function restoreVersion(tab: Tab, entry: VersionEntry): Promise<Tab | undefined> {
  const own = tab.file
  if (!own || !canRestore(tab, entry)) return
  const file = await read(entry)
  const next = await reopenTab(tab, tab.kind, { ...file, id: own.id, name: own.name })
  if (next && next !== tab) {
    next.dirty = true
    // the user's name, a pending Save As (a rename the browser could not make on disk) and
    // the file's history state stay: the next save must not overwrite the old name's file
    next.title = tab.title
    next.named = tab.named
    next.renamed = tab.renamed
    next.saveAsFirst = tab.saveAsFirst
    next.versionKept = tab.versionKept
    next.firstReplaced = tab.firstReplaced
  }
  return next
}

/** Compare with current: the editor's own compare, given the version (Docs, PDF). */
export async function compareVersion(tab: Tab, entry: VersionEntry): Promise<void> {
  if (!canCompare(tab, entry)) return
  tab.send({ type: 'compare', file: await read(entry) })
}
