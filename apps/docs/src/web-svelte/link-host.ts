// SPDX-License-Identifier: Apache-2.0
import type { EditorContext } from '@gladoffice/platform'
import { FEATURE_SVG } from '@gladoffice/platform/features'

/**
 * The shell's linked tabs (docs/spec/shell.md, Linked tabs) and its libraries
 * (docs/spec/libraries.md, 5), set when the editor mounts: Edit picture in a new tab and
 * Insert › Picture's Image library and SVG library are hidden without them.
 */
export const linkHost: {
  openLinked?: EditorContext['openLinked']
  openLibrary?: EditorContext['openLibrary']
} = {}

/** Take the mounting context's linked tabs and libraries; the result gives them back. */
export function useHostLinks(context: EditorContext): () => void {
  const openLinked = context.openLinked
  const openLibrary = context.openLibrary?.bind(context)
  Object.assign(linkHost, { openLinked, openLibrary })
  return () => {
    if (linkHost.openLinked === openLinked) linkHost.openLinked = undefined
    if (linkHost.openLibrary === openLibrary) linkHost.openLibrary = undefined
  }
}

/**
 * Edit in the SVG Vector editor is offered (docs/spec/docs-insert-ui.md, SVG pictures):
 * the host has linked tabs and the SVG switch is on.
 */
export const svgEditing = (featureSvg = FEATURE_SVG): boolean => featureSvg && !!linkHost.openLinked
