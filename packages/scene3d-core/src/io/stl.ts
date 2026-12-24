// SPDX-License-Identifier: Apache-2.0
/** Reading an STL with three.js's own loader, here or in a worker (obj.ts packs it). */
import { DoubleSide, Group, Mesh, MeshStandardMaterial } from 'three'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { ModelError } from './gltf'

/** triangles a text model (OBJ, ASCII STL) may have: three's readers hold them as plain
 * numbers first, and 3 million took over 2 GB (security review 2026-11-13) */
export const MAX_TEXT_TRIANGLES = 1_000_000

/** the surface of a model without materials: a neutral grey, lit from both sides */
export const plain = () =>
  new MeshStandardMaterial({ color: 0xb0b0b0, roughness: 0.6, metalness: 0, side: DoubleSide })

/** a binary STL: its triangle count matches its length */
const binaryStl = (bytes: Uint8Array) =>
  bytes.length >= 84 &&
  84 + 50 * new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(80, true) ===
    bytes.length

/** the model; a ModelError `unreadable` for too many facets */
export function readStl(bytes: Uint8Array): { object: Group; missing: string[] } {
  if (!binaryStl(bytes)) {
    let triangles = 0
    for (const _ of new TextDecoder().decode(bytes).matchAll(/\bfacet\b/g))
      if (++triangles > MAX_TEXT_TRIANGLES) throw new ModelError('unreadable')
  }
  const geometry = new STLLoader().parse(bytes.slice().buffer)
  const material = plain()
  if (geometry.hasAttribute('color')) material.vertexColors = true
  return { object: new Group().add(new Mesh(geometry, material)), missing: [] }
}
