// SPDX-License-Identifier: Apache-2.0
// New documents: Home's New buttons and the File menu's New (links open in open-link.ts).
import type { DesignBlank, OfficeFile } from '@gladoffice/platform'
import { homeCategories, isViewer, messageForError, SCENE_LIST, tileKind } from '../file-kind'
import { t } from '../i18n/runtime.svelte'
import { notify } from './notices.svelte'
import { openLibrary } from './libraries.svelte'
import { createTab, type Tab } from './workspace.svelte'

type Category = (typeof homeCategories)[number]

/** A new, unsaved document of a Home card's kind. */
export function createNew({ id, kind, blank }: Category, project?: DesignBlank['project']): void {
  if (blank)
    createTab(kind, undefined, undefined, true, undefined, {
      ...blank,
      name: t(`untitled_${id}`),
      ...(project ? { project } : {}),
    })
  else createTab(kind)
}

/** The Home card of a tab's document: its tile's (a deck is Slides', a website Website & App's). */
function categoryOf(tab: Tab): Category {
  const id = tileKind(tab.kind, tab.docKind)
  return (homeCategories.find((card) => card.id === id) ??
    homeCategories.find((card) => card.id === tab.kind))!
}

/** File › New (docs/spec/shell.md, New and Open with): what the tab's Home card makes. */
export function newLike(tab: Tab): void {
  if (isViewer(tab.kind)) return
  createNew(categoryOf(tab))
}

/**
 * A new 3D tab on the sample scene list (docs/spec/scene3d.md, New from template): File ›
 * New from template… in a 3D tab, Home's 3D card count and its new link.
 */
export function openSceneList(): void {
  createTab('scene3d', undefined, undefined, true, SCENE_LIST)
}

/**
 * File › New from template… (and New from asset…, New from image library…): the tab's
 * library, opened from this tab (docs/spec/libraries.md, 2); in a 3D tab, a new 3D tab on
 * the sample scenes.
 */
export function newFromTemplateLike(tab: Tab): void {
  const { id } = categoryOf(tab)
  if (id === 'scene3d') return openSceneList()
  // File › New from asset… in the SVG Vector editor (svg-editor.md, SVG assets)
  if (id === 'svg') return openLibrary('svg-assets', { new: tab.id })
  // File › New from image library… in the Image editor (image-editor.md, Image library)
  if (id === 'image') return openLibrary('pictures', { new: tab.id })
  openLibrary('templates', { new: tab.id })
}

/**
 * A new document made from dropped files (Home's PDF card; docs/spec/shell.md, PDF card
 * drop): the files are read, never stored, so they never become recent files, and the
 * new tab's editor gets them as `EditorContext.sources`.
 */
export async function createNewFrom({ kind }: Category, dropped: File[]): Promise<void> {
  const sources: OfficeFile[] = []
  for (const file of dropped) {
    try {
      sources.push({
        id: crypto.randomUUID(),
        name: file.name,
        bytes: new Uint8Array(await file.arrayBuffer()),
        mimeType: file.type,
        lastModified: file.lastModified,
      })
    } catch (error) {
      notify(() => t('readFailed', { name: file.name, error: messageForError(error) }), error)
      return
    }
  }
  if (!sources.length) return
  const tab = createTab(kind)
  tab.sources = sources
  // made from files: not an empty document (libraries.md, 3)
  tab.untouched = false
}
