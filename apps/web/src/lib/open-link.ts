// SPDX-License-Identifier: Apache-2.0
// The documents that new links and deep links name (docs/spec/shell.md, New links, Deep links):
// loaded only when the visitor arrives by one.
import type { OfficeFile } from '@gladoffice/platform'
import { BLANK_FORMATS, type BlankFormatId } from '../blank-formats'
import { homeCategories, isViewer } from '../file-kind'
import { t } from '../i18n/runtime.svelte'
import { hiddenCategory } from '../template-counts'
import type { NewFormat, NewTarget } from '../new-links'
import { createNew, openSceneList } from './new-link.svelte'
import { notify } from './notices.svelte'
import { openLibrary } from './libraries.svelte'
import { openHomePage } from './ui.svelte'
import { activate, createTab, createTemplateTab, openFilesIn } from './workspace.svelte'

type Category = (typeof homeCategories)[number]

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
  // a picker only right after a click or key, so without one the Other viewers/editors page, whose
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
  // an old library link (libraries.md, 1): its library over Home
  if (target.library) {
    activate('home', false)
    return openLibrary(target.library)
  }
  if (target.piece) {
    activate('home', false)
    const { openMusicPiece } = await import('./music-library.svelte')
    return openMusicPiece(target.piece)
  }
  const file = target.format && (await seed(target.format, category.id))
  if (!file) return createNew(category, target.project)
  const tab = createTab(category.kind, file)
  // still a new document: the first save asks where, and no file was opened
  tab.named = false
  tab.fromFile = false
  tab.openedAs = undefined
  tab.seedFromFile()
  // a blank document in its format (libraries.md, 3)
  tab.untouched = true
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
  const meta = templateLibrary.index.find(
    (meta) => meta.id === id && !hiddenCategory(meta.category),
  )
  if (!meta) {
    notify(() => t('templateNotFound'), true)
    return activate('home', false)
  }
  createTemplateTab(meta)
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
