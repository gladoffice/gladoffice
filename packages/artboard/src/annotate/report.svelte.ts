// SPDX-License-Identifier: Apache-2.0
/**
 * Annotate mode as the shell sees it (docs/spec/ai.md, Annotate for AI): whether this editor
 * offers it and whether it is on, for the agent dock's Annotate (shell.md, Agent dock,
 * Composer tool buttons), and the dock's toggle.
 */
import { untrack } from 'svelte'
import type { AnnotateReport } from '@gladoffice/platform'
import { editor } from '../store/editorStore.svelte'
import { annotate } from './state.svelte'

/** An AI is reachable and the view takes marks (Slide Master view does not: an AI is sent the slides). */
export const annotateOffered = (): boolean => annotate.available && !editor.masterView

/** The dock's Annotate: turns the mode off, or on where it is offered. */
export function toggleAnnotate(): void {
  if (annotate.active) annotate.close()
  else if (annotateOffered()) annotate.open()
}

/** Report the state with `report` now and whenever it changes; the answer stops it. */
export function watchAnnotate(report: ((state: AnnotateReport) => void) | undefined): () => void {
  if (!report) return () => {}
  return $effect.root(() => {
    $effect(() => {
      const state = { offered: annotateOffered(), active: annotate.active }
      untrack(() => report(state))
    })
  })
}
