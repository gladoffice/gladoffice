// SPDX-License-Identifier: Apache-2.0
/**
 * The Calendar and contacts viewer (docs/spec/viewers.md, Calendar and contacts): ics
 * events in a list and a month view, vcf contacts with their details, in the shared viewer
 * frame. The shell imports this module only when such a file opens.
 */
import type { EditorContext, EditorHandle } from '@gladoffice/platform'
import { mountViewer } from '@gladoffice/viewer-kit'
import { openCalendar } from './viewer.svelte'

/** the extensions this viewer opens */
export const EXTENSIONS = ['ics', 'vcf']

export function mountEditor(container: HTMLElement, context: EditorContext): Promise<EditorHandle> {
  return mountViewer(container, context, 'calendar', openCalendar)
}
