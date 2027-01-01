// SPDX-License-Identifier: Apache-2.0
// Writes one recovery copy (docs/spec/svg-editor.md, Recovery copy off the page): the drawing
// comes without its layers first, then the layers in parts.
import type { Project } from '../model/types'
import { serializeSvgFile } from './svg-file'

export interface CopyStart {
  drawing: Omit<Project, 'nodes'>
  /** how many layers follow */
  layers: number
}
export type CopyLayers = [string, Project['nodes'][string]][]

let start: CopyStart
const layers: CopyLayers = []

self.onmessage = ({ data }: MessageEvent<CopyStart | CopyLayers>) => {
  if (Array.isArray(data)) for (const layer of data) layers.push(layer)
  else start = data
  if (layers.length < start.layers) return
  try {
    const project = { ...start.drawing, nodes: Object.fromEntries(layers) }
    const bytes = new TextEncoder().encode(serializeSvgFile(project))
    self.postMessage({ bytes }, { transfer: [bytes.buffer] })
  } catch (error) {
    self.postMessage({ error: String(error) })
  }
}
