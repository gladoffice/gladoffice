// SPDX-License-Identifier: Apache-2.0
/**
 * The 3D model viewer's Save As formats (docs/spec/viewers.md, 3D model), as data: its
 * converters add the writers, the conversion table lists them (conversions.md, 10.1).
 */
import type { SaveFormat } from '@gladoffice/platform'

export const MODEL_FORMATS = {
  glb: { id: 'glb', extensions: ['glb'], mimeType: 'model/gltf-binary' },
  obj: { id: 'obj', extensions: ['obj'], mimeType: 'model/obj' },
  stl: { id: 'stl', extensions: ['stl'], mimeType: 'model/stl' },
} satisfies Record<string, SaveFormat>
