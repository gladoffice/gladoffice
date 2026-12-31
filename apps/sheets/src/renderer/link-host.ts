// SPDX-License-Identifier: Apache-2.0
import type { EditorContext } from '@gladoffice/platform'

/**
 * The shell's tabs, set when the editor mounts: linked ones (docs/spec/shell.md, Linked tabs;
 * Edit picture in a new tab is hidden without it) and new unsaved documents (a chart film,
 * docs/spec/data-film.md).
 */
export const linkHost: {
  openLinked?: EditorContext['openLinked']
  openNew?: EditorContext['openNew']
} = {}
