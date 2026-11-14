// SPDX-License-Identifier: Apache-2.0
import type { EditorContext } from '@gladoffice/platform'
import { FEATURE_SVG } from '@gladoffice/platform/features'

/**
 * The shell's linked tabs (docs/spec/shell.md, Linked tabs), set when the editor mounts:
 * Edit picture in a new tab is hidden without it.
 */
export const linkHost: { openLinked?: EditorContext['openLinked'] } = {}

/**
 * Edit in the SVG Vector editor is offered (docs/spec/docs-insert-ui.md, SVG pictures):
 * the host has linked tabs and the SVG switch is on.
 */
export const svgEditing = (featureSvg = FEATURE_SVG): boolean => featureSvg && !!linkHost.openLinked
