// SPDX-License-Identifier: Apache-2.0
import { lazyPart } from '@gladoffice/ui/svelte/lazy-part'

/**
 * Docs' panels, ruler and ink, each loaded when it first opens (editors.md, Docs, First open), and the
 * Ask AI popover, loaded only once an AI provider is configured; Find stays in the first open. Idle preload fetches the ruler and
 * non-AI panels for an open Docs tab
 * (`onUseAfterOpen` of `kindBuild` in apps/web/src/shell-registry.ts).
 */
export const docsPanels = {
  ruler: lazyPart(() => import('./Ruler.svelte')),
  navigation: lazyPart(() => import('./NavigationPane.svelte')),
  markdownTools: lazyPart(() => import('./MarkdownTools.svelte')),
  comments: lazyPart(() => import('./CommentsPanel.svelte')),
  styles: lazyPart(() => import('./StylesPane.svelte')),
  compare: lazyPart(() => import('./ComparePanel.svelte')),
  accessibility: lazyPart(() => import('./AccessibilityPanel.svelte')),
  ask: lazyPart(() => import('./AiAskPopover.svelte')),
  ink: lazyPart(() => import('./InkOverlay.svelte')),
}

/** Load every panel: for a host or a test that needs them all at once. */
export function loadDocsPanels(): Promise<unknown> {
  return Promise.all(Object.values(docsPanels).map((part) => part.load()))
}
