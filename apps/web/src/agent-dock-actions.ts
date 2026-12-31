// SPDX-License-Identifier: Apache-2.0
/**
 * The agent dock's composer tool buttons for the active tab (docs/spec/shell.md, Agent dock,
 * Composer tool buttons): an editor's own AI entry folded into the assistant (owner design,
 * 2026-12-05). Annotate, on the artboard editors (Design, Website & App, Slides, Video) and the PDF
 * editor, while the editor offers annotate mode; it toggles the mode and is pressed while it is on.
 */
import type { AgentPanelAction } from '@gladoffice/ai-web/agent-panel'
import type { AnnotateReport, EditorKind } from '@gladoffice/platform'
import type { ShellToEditor } from './protocol'

/** The artboard editors (every document kind of Design and Slides) and PDF. */
const ANNOTATE_KINDS: ReadonlySet<EditorKind> = new Set(['design', 'slides', 'pdf'])

interface DockActionTab {
  readonly kind: EditorKind
  /** what the editor reported with `onAnnotate` */
  readonly annotate?: AnnotateReport | undefined
  send(message: ShellToEditor): void
}

interface DockActionStrings {
  annotate: string
  annotateHint: string
}

/** The composer tool buttons of `tab`; none on Home or for an editor without one. */
export function agentDockActions(
  tab: DockActionTab | undefined,
  strings: DockActionStrings,
  icon: (name: 'annotate') => string,
): AgentPanelAction[] {
  if (!tab || !ANNOTATE_KINDS.has(tab.kind) || !tab.annotate?.offered) return []
  return [
    {
      id: 'annotate',
      label: strings.annotate,
      title: strings.annotateHint,
      icon: icon('annotate'),
      pressed: tab.annotate.active,
      run: () => tab.send({ type: 'annotate' }),
    },
  ]
}
