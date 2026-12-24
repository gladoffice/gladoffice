// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
// Modified by GladOffice.
import {
  ImageUp,
  Layers,
  LayoutTemplate,
  MessageSquare,
  Palette,
  PenTool,
  Shapes,
  Type,
} from 'lucide'
import { AnimateIcon } from '../ui/animate-icon'
import { editor } from '../../store/editorStore.svelte'
import type { PanelId } from '../../store/panel-id'
import { ui } from '../uiState.svelte'

/**
 * The left rail's tabs (phones: bottom tabs): Templates opens the template library over the
 * editor (docs/spec/editors/design.md, Template library in the editor), the others a panel
 */
export const TABS: { id: PanelId | 'templates'; label: string; icon: typeof Shapes }[] = [
  { id: 'templates', label: 'Templates', icon: LayoutTemplate },
  { id: 'design', label: 'Design', icon: Palette },
  { id: 'elements', label: 'Elements', icon: Shapes },
  { id: 'text', label: 'Text', icon: Type },
  { id: 'uploads', label: 'Uploads', icon: ImageUp },
  { id: 'draw', label: 'Draw', icon: PenTool },
  { id: 'animate', label: 'Animate', icon: AnimateIcon },
  { id: 'layers', label: 'Layers', icon: Layers },
  { id: 'comments', label: 'Comments', icon: MessageSquare },
]

/** the tabs this editor offers: Design only with the host's design services */
export function shownTabs(): typeof TABS {
  return editor.hasDesignPanel ? TABS : TABS.filter((tab) => tab.id !== 'design')
}

/** Open the template library (the rail's Templates, Change layout, Choose a template). */
export function openTemplateLibrary(): void {
  ui.templateLibrary = {}
}

/** A tab was pressed: the library, or its panel opened or closed. */
export function pressTab(id: PanelId | 'templates'): void {
  if (id === 'templates') openTemplateLibrary()
  else editor.activePanel = editor.activePanel === id ? null : id
}
