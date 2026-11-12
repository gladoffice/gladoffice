// SPDX-License-Identifier: Apache-2.0
import type { EditorContext } from '@gladoffice/platform';

/**
 * The shell's linked tabs (docs/spec/shell.md, Linked tabs), set when the editor mounts:
 * Edit picture in a new tab is hidden without it.
 */
export const linkHost: { openLinked?: EditorContext['openLinked'] } = {};
