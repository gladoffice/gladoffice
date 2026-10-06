import { createContext } from 'svelte'
import type { ArtboardDocument, Template, TemplateMeta } from '../types'
import type { SearchResources } from '../search/templateSearch'

/** What the web app provides to the editor: templates, persistence and navigation. */
export interface EditorConfig {
  /** template catalog shown in the Templates panel (metadata only) */
  templates?: TemplateMeta[]
  /** localized display name of a template category id */
  categoryLabel?: (id: string, locale: string) => string
  /** resolve full template content on demand */
  loadTemplate?: (id: string) => Promise<Template>
  /** called by autosave and ctrl+s */
  onSave?: (doc: ArtboardDocument) => void | Promise<void>
  /** back/home navigation from the top bar; hidden when absent */
  onBack?: () => void
  /**
   * store a brand-new document the editor derived from the open one (e.g.
   * "create resized copies"); `open: true` asks the host to switch to it.
   * The copies feature is hidden when absent.
   */
  onCreateDocument?: (doc: ArtboardDocument, opts: { open: boolean }) => void | Promise<void>
  /** heavy multilingual search data, loaded on first search in the Templates panel */
  loadSearchResources?: () => Promise<SearchResources>
}

export const [getEditorConfig, setEditorConfig] = createContext<EditorConfig>()
