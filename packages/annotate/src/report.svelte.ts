// SPDX-License-Identifier: Apache-2.0
/**
 * Annotate mode as the shell sees it (docs/spec/ai.md, Annotate for AI): whether this editor
 * offers it and whether it is on, for the agent dock's Annotate (shell.md, Agent dock,
 * Composer tool buttons), and the dock's toggle.
 */
import { untrack } from 'svelte'
import type { AnnotateReport } from '@gladoffice/platform'
import { annotate } from './state.svelte'

/** An AI is reachable and the editor's view takes marks. */
const offered = (takesMarks: () => boolean): boolean => annotate.available && takesMarks()

/** The dock's Annotate: turns the mode off, or on where it is offered. */
export function toggleAnnotate(takesMarks: () => boolean): void {
  if (annotate.active) annotate.close()
  else if (offered(takesMarks)) annotate.open()
}

/** Report the state with `report` now and whenever it changes; the answer stops it. */
export function watchAnnotate(
  report: ((state: AnnotateReport) => void) | undefined,
  takesMarks: () => boolean,
): () => void {
  if (!report) return () => {}
  return $effect.root(() => {
    $effect(() => {
      const state = { offered: offered(takesMarks), active: annotate.active }
      untrack(() => report(state))
    })
  })
}
