// SPDX-License-Identifier: Apache-2.0
import type { EditorContext } from '@gladoffice/platform'

/**
 * What the shell does for the editor, set when it mounts: linked tabs (docs/spec/shell.md, Linked tabs;
 * Edit picture in a new tab is hidden without it), new unsaved documents, and chart films to open as
 * one (docs/spec/data-film.md).
 */
export const linkHost: {
  openLinked?: EditorContext['openLinked']
  openNew?: EditorContext['openNew']
  chartFilm?: EditorContext['chartFilm']
  readChartFilm?: EditorContext['readChartFilm']
} = {}
