// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
import {
  ImageUp,
  Layers,
  LayoutTemplate,
  MessageSquare,
  PenTool,
  Shapes,
  Sparkles,
  Type,
} from 'lucide'
import type { PanelId } from '../../store/editorStore.svelte'

/** The left rail's panels (phones: bottom tabs) */
export const TABS: { id: PanelId; label: string; icon: typeof Shapes }[] = [
  { id: 'templates', label: 'Templates', icon: LayoutTemplate },
  { id: 'elements', label: 'Elements', icon: Shapes },
  { id: 'text', label: 'Text', icon: Type },
  { id: 'uploads', label: 'Uploads', icon: ImageUp },
  { id: 'draw', label: 'Draw', icon: PenTool },
  { id: 'animate', label: 'Animate', icon: Sparkles },
  { id: 'layers', label: 'Layers', icon: Layers },
  { id: 'comments', label: 'Comments', icon: MessageSquare },
]
