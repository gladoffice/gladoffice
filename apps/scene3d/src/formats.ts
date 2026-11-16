// SPDX-License-Identifier: Apache-2.0
/**
 * What the 3D editor saves and exports (docs/spec/scene3d.md, Save As and Export), as data:
 * the mount offers them, the conversion table lists them (conversions.md, 10.1).
 */
import type { SaveFormat } from '@gladoffice/platform'

export const GLB: SaveFormat = { id: 'glb', extensions: ['glb'], mimeType: 'model/gltf-binary' }
/**
 * a scene written as plain geometry: names, lights, cameras and parameters are lost, so
 * Save As writes them as a copy and the tab keeps its scene (scene3d.md, Save As and Export)
 */
export const EXPORTS: SaveFormat[] = [
  { id: 'obj', extensions: ['obj'], mimeType: 'model/obj', notice: 'lossy', export: true },
  { id: 'stl', extensions: ['stl'], mimeType: 'model/stl', notice: 'lossy', export: true },
]
export const FORMATS = [GLB, ...EXPORTS]
