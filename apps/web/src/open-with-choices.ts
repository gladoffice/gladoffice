// SPDX-License-Identifier: Apache-2.0
// The shell registry's "Open with" table (shell-registry.ts re-exports it), in a module of its own
// so the registry stays under the file-size ceiling (docs/spec/quality.md, Code).
import type { EditorKind } from '@gladoffice/platform'

/**
 * Formats more than one editor opens, the first being the default (file-kind.ts,
 * `editorChoiceFor`, which documents each; docs/spec/editors.md, Code & Text › Editor
 * choice). The conversion table reads them too (docs/spec/conversions.md, 10.1).
 */
export interface OpenWithChoice {
  id: 'markdown' | 'delimited' | 'html' | 'svg' | 'video' | 'json' | 'model' | 'text' | 'subtitles'
  extensions: readonly string[]
  editors: readonly EditorKind[]
}
export const openWithChoices: readonly OpenWithChoice[] = [
  { id: 'markdown', extensions: ['md', 'markdown'], editors: ['code', 'docs'] },
  { id: 'delimited', extensions: ['csv', 'tsv'], editors: ['sheets', 'code'] },
  { id: 'html', extensions: ['html', 'htm'], editors: ['code', 'docs'] },
  { id: 'svg', extensions: ['svg'], editors: ['svg', 'code', 'image'] },
  // Docs reads plain text (docs/spec/conversions.md, 8. PDF)
  { id: 'text', extensions: ['txt'], editors: ['code', 'docs'] },
  // the Video viewer plays it; Audio opens its sound (docs/spec/audio.md, Formats)
  { id: 'video', extensions: ['mp4', 'webm', 'mov', 'm4v'], editors: ['video', 'audio'] },
  { id: 'json', extensions: ['json'], editors: ['code', 'sheets'] },
  // cues in a table, or the file's own text (docs/spec/subtitles.md, 9)
  { id: 'subtitles', extensions: ['srt', 'vtt'], editors: ['subtitles', 'code'] },
  // the viewer shows it; the 3D editor edits it (docs/spec/scene3d.md)
  { id: 'model', extensions: ['glb', 'gltf', 'obj', 'stl'], editors: ['model', 'scene3d'] },
]
