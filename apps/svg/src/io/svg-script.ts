// SPDX-License-Identifier: Apache-2.0
// An SVG's own `<script>` (docs/spec/svg-editor.md, Import safety): kept in the file's head,
// never run in the editor; Run script preview plays the drawing with it on the content origin.
import type { Project } from '../model/types'
import { serializeSvgFile } from './svg-file'

/** Whether the drawing carries a script of its own (kept from the opened file). */
export function hasOwnScript(project: Project): boolean {
  return project.preserved?.head?.some((entry) => /<script[\s>/]/i.test(entry)) ?? false
}

/** The page Run script preview shows: the saved drawing, scripts included, fitted to the frame. */
export function scriptPreviewHtml(project: Project): string {
  return (
    '<!doctype html><html><head><meta charset="utf-8">' +
    '<style>html,body{margin:0;height:100%}body{display:grid;place-items:center}svg{max-width:100%;max-height:100vh;height:auto}</style>' +
    `</head><body>${serializeSvgFile(project)}</body></html>`
  )
}
