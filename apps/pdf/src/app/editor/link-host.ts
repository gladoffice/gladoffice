// SPDX-License-Identifier: Apache-2.0
import type { EditorContext } from '@gladoffice/platform';

/**
 * The shell's linked tabs (docs/spec/shell.md, Linked tabs) and its libraries
 * (docs/spec/libraries.md, 5), set when the editor mounts: Edit picture in a new tab and
 * Insert image's Image library and SVG library are hidden without them.
 */
export const linkHost: {
  openLinked?: EditorContext['openLinked'];
  openLibrary?: EditorContext['openLibrary'];
} = {};
