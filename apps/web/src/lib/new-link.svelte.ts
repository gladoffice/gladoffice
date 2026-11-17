// SPDX-License-Identifier: Apache-2.0
// New documents: Home's New buttons and the new links (docs/spec/shell.md, New links).
import type { OfficeFile } from '@gladoffice/platform'
import { BLANK_FORMATS, type BlankFormatId } from '../blank-formats'
import {
  categoryGalleryRoute,
  homeCategories,
  IMAGE_LIBRARY,
  isViewer,
  messageForError,
  readHashRoute,
  SCENE_LIST,
  SOUND_EFFECTS,
  templateRoute,
  tileKind,
} from '../file-kind'
import { t } from '../i18n/runtime.svelte'
import { hiddenCategory } from '../template-counts'
import type { NewFormat, NewTarget } from '../new-links'
import { notify } from './notices.svelte'
import { openHomePage, ui } from './ui.svelte'
import { activate, createTab, openFilesIn, type Tab } from './workspace.svelte'

type Category = (typeof homeCategories)[number]

/** A new, unsaved document of a Home card's kind. */
export function createNew({ id, kind, blank }: Category): void {
  if (blank)
    createTab(kind, undefined, undefined, true, undefined, { ...blank, name: t(`untitled_${id}`) })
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
 * A new Image tab with the image library browser open (docs/spec/image-editor.md, Image
 * library): Home's Image card count and its new link.
 */
export function openImageLibrary(): void {
  createTab('image', undefined, undefined, true, IMAGE_LIBRARY)
}

/**
 * A new Audio tab with its Sound effects list open (docs/spec/audio.md, Sound effects): Home's
 * Audio card count and its new link.
 */
export function openSoundEffects(): void {
  createTab('audio', undefined, undefined, true, SOUND_EFFECTS)
}

/**
 * File › New from template…: the gallery over Home, as the tab's Home card opens it; in a
 * 3D tab, a new 3D tab on the sample scenes.
 */
export function newFromTemplateLike(tab: Tab): void {
  if (categoryOf(tab).id === 'scene3d') return openSceneList()
  // File › New from asset… in the SVG Vector editor (svg-editor.md, SVG assets)
  if (categoryOf(tab).id === 'svg') return void (ui.svgAssets = true)
  // File › New from image library… in the Image editor (image-editor.md, Image library)
  if (categoryOf(tab).id === 'image') return openImageLibrary()
  const route = categoryGalleryRoute(categoryOf(tab).id)
  if (!route) return
  activate('home')
  ui.templateLink = templateRoute(readHashRoute(route))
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
      notify(() => t('readFailed', { name: file.name, error: messageForError(error) }), true)
      return
    }
  }
  if (!sources.length) return
  createTab(kind).sources = sources
}

/**
 * The empty file a format starts from, for the editors that take their save format from
 * the file they hold; Sheets and Docs start in .xlsx and .docx on their own.
 */
async function seed(format: NewFormat, id: Category['id']): Promise<OfficeFile | undefined> {
  if (format === 'pptx') {
    const { createBlankPptx } = await import('@gladoffice/pptx-engine')
    return {
      id: crypto.randomUUID(),
      name: `${t('untitled_slides')}.pptx`,
      bytes: await createBlankPptx(),
      mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      lastModified: Date.now(),
    }
  }
  if (format === 'md' && id === 'code')
    return {
      id: crypto.randomUUID(),
      name: `${t('untitled_code')}.md`,
      bytes: new Uint8Array(),
      mimeType: 'text/markdown',
      lastModified: Date.now(),
    }
  return undefined
}

/**
 * Open the document a new link names, or Home. The `#/new/…` entry the visitor arrived at
 * gives way to `#/home` first, so the tab's entry follows it and Back never makes another
 * document.
 */
export async function openNewLink(target: NewTarget | undefined): Promise<void> {
  // a viewer has no new document: its link asks for a file of its formats; a browser shows
  // a picker only right after a click or key, so without one the Other viewers page, whose
  // button asks (viewers.md, The viewer frame)
  const viewer = target && isViewer(target.category) ? target.category : undefined
  const picker = viewer && navigator.userActivation?.isActive !== false
  const route = viewer && !picker ? 'viewers' : 'home'
  history.replaceState(null, '', `${location.pathname}${location.search}#/${route}`)
  if (viewer) {
    activate('home', false)
    return picker ? openFilesIn(viewer) : openHomePage('viewers')
  }
  const category = target && homeCategories.find((card) => card.id === target.category)
  if (!category) return activate('home', false)
  if (target.scenes) {
    activate('home', false)
    return openSceneList()
  }
  if (target.library) {
    activate('home', false)
    return openImageLibrary()
  }
  if (target.sounds) {
    activate('home', false)
    return openSoundEffects()
  }
  if (target.assets) {
    activate('home', false)
    ui.svgAssets = true
    return
  }
  if (target.piece) {
    activate('home', false)
    const { openMusicPiece } = await import('./music-library.svelte')
    return openMusicPiece(target.piece)
  }
  const file = target.format && (await seed(target.format, category.id))
  if (!file) return createNew(category)
  const tab = createTab(category.kind, file)
  // still a new document: the first save asks where, and no file was opened
  tab.named = false
  tab.fromFile = false
  tab.openedAs = undefined
  tab.saveAsFirst = true
}

/**
 * A deep link's template (docs/spec/shell.md, Deep links): a new document from it, as Use this
 * template makes one, over Home; an id the catalogue does not know leaves Home with a notice.
 * The editor loads the template in the interface language when it has it, else in its own.
 */
export async function openTemplateLink(id: string): Promise<void> {
  history.replaceState(null, '', `${location.pathname}${location.search}#/home`)
  const { templateLibrary } = await import('@gladoffice/templates')
  // a template of a part whose switch is off is not known (architecture.md, Feature switches)
  if (!templateLibrary.index.some((meta) => meta.id === id && !hiddenCategory(meta.category))) {
    notify(() => t('templateNotFound'), true)
    return activate('home', false)
  }
  createTab('design', undefined, undefined, true, id)
}

/**
 * A deep link's blank format, in a style when it names one (docs/spec/shell.md, Deep links:
 * Start blank in a style): a new, unsaved document of that format over Home; its editor
 * dresses it in the style as it opens (editors.md, Start blank in a style).
 */
export function openFormatLink(format: BlankFormatId, style?: string): void {
  history.replaceState(null, '', `${location.pathname}${location.search}#/home`)
  const { kind, blank, untitled } = BLANK_FORMATS[format]
  createTab(kind, undefined, undefined, true, undefined, {
    ...blank,
    name: t(untitled),
    ...(style ? { style } : {}),
  })
}
