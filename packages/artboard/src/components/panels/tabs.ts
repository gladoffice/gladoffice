// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.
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
import { editor, type PanelId } from '../../store/editorStore.svelte'

/** The left rail's panels (phones: bottom tabs) */
export const TABS: { id: PanelId; label: string; icon: typeof Shapes }[] = [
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
