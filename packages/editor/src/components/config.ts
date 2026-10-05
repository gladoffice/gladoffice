import { createContext, useContext } from 'react'
import type { ArtboardDocument, Template, TemplateMeta } from '../types'
import type { SearchResources } from '../search/templateSearch'

/**
 * Host-app integration. The editor is embeddable: the host provides templates,
 * persistence and navigation; everything else is self-contained.
 */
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
  /** open a saved .oab file (desktop apps can override with a native dialog) */
  onOpenFile?: () => void
  /**
   * store a brand-new document the editor derived from the open one (e.g.
   * "create resized copies"); `open: true` asks the host to switch to it.
   * The copies feature is hidden when absent.
   */
  onCreateDocument?: (doc: ArtboardDocument, opts: { open: boolean }) => void | Promise<void>
  /** heavy multilingual search data, loaded on first search in the Templates panel */
  loadSearchResources?: () => Promise<SearchResources>
}

export const EditorConfigContext = createContext<EditorConfig>({})
export const useEditorConfig = () => useContext(EditorConfigContext)
