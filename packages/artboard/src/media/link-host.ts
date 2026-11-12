// SPDX-License-Identifier: Apache-2.0
import type { EditorContext } from '@gladoffice/platform'

/**
 * The host's linked tabs (docs/spec/shell.md, Linked tabs), set when the editor mounts:
 * the menu entries that open a picture or the page's music in a linked tab are hidden
 * without it.
 */
export const linkHost: { openLinked?: EditorContext['openLinked'] } = {}
