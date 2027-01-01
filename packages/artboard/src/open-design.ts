// SPDX-License-Identifier: Apache-2.0
// The document a mounted editor starts with: a .glad file's, a template's copy or a blank.
import type { Framework } from '@gladoffice/platform/github-place'
import { missingPictures } from './components/overlays.svelte'
import type { GladReadNotes } from './export/glad-files'
import { resolveKind } from './export/html/kind'
import { adoptFileFonts } from './fonts/deck-fonts'
import { layoutElements, layoutsOf } from './layouts/layouts'
import type { ArtboardEditorContext } from './mount-context'
import type { ArtboardDocument, AudioClip } from './types'
import { fillDeco } from './utils/deco'
import { createDocument, docFromTemplate, UNTITLED_DESIGN } from './utils/factory'
import { inlineTemplateImages } from './utils/inlineImages'
import { templateMusic } from './utils/template-sound'

export const DEFAULT_BLANK: NonNullable<ArtboardEditorContext['blank']> = {
  width: 1080,
  height: 1080,
}

/** a new website with articles: its standard pages on, and the project Publish proposes */
function withProject(doc: ArtboardDocument, project?: Framework) {
  if (!project || resolveKind(doc) !== 'site') return
  doc.site = {
    ...doc.site,
    standardPages: { article: true, lists: true },
    publish: { github: { repository: '', [project]: true } },
  }
}

export async function openDesign(
  context: ArtboardEditorContext,
): Promise<{ doc: ArtboardDocument; music?: AudioClip[] }> {
  if (context.file) {
    const { readGlad } = await import('./export/glad-package')
    // no `resets` in the notes: naming them clones the document (design.md, Forward safety)
    const notes: GladReadNotes = { ignored: [] }
    const doc = await readGlad(context.file.bytes, notes)
    // a newer minor's file opens read-only: the shell makes its first save a Save As
    if (notes.newer) context.onImportReport?.({ compat: [], items: [], newer: notes.newer })
    // the file's own fonts, before anything draws (docs/spec/font-embedding.md, 5)
    await adoptFileFonts(doc)
    // a file saved before decoration kinds existed gets the sure ones
    fillDeco(doc)
    return { doc }
  }
  if (context.template) {
    if (!context.templates) throw new Error('A template id needs a template library')
    // in the language its preview chose, else the reader's, when it has a translation
    const template = await context.templates.load(
      context.template,
      context.templateLang ?? context.lang,
    )
    const doc = docFromTemplate(await inlineTemplateImages(template, fetch, missingPictures))
    // the shell's "Untitled …" of its kind, never the template's name (shell.md, Names never
    // come from a template)
    doc.name = context.blank?.name ?? UNTITLED_DESIGN
    withProject(doc, context.blank?.project)
    // a video template's library music is rendered once the editor is up (video.md, 1)
    return { doc, music: templateMusic(template) }
  }
  const blank = context.blank ?? DEFAULT_BLANK
  const doc = createDocument(blank)
  if (blank.kind) doc.kind = blank.kind
  withProject(doc, blank.project)
  // a new presentation starts on a Title Slide, as PowerPoint's does; so does a blank in a
  // style, whose title and subtitle show its fonts (docs/spec/editors.md, Start blank in a style)
  if (blank.kind === 'deck' || blank.style) {
    const title = layoutsOf(doc).find((l) => l.id === 'title-slide')
    if (title) {
      doc.pages[0]!.elements = layoutElements(title)
      doc.pages[0]!.layout = title.id
    }
  }
  if (blank.style && context.design?.startBlank) {
    // a style that cannot be applied leaves the plain blank
    const styled = await context.design.startBlank(doc, blank.style).catch(() => undefined)
    if (styled) return { doc: styled.doc }
  }
  return { doc }
}
