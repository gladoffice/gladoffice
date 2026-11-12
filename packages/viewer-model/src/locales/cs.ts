// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  model: '3D model',
  editIn3d: 'Edit in 3D editor',
  resetView: 'Obnovit pohled',
  wireframe: 'Drátěný model',
  grid: 'Mřížka',
  axes: 'Osy',
  size: 'Velikost {x} × {y} × {z}',
  triangles: 'Trojúhelníky: {count}',
  vertices: 'Vrcholy: {count}',
  missing: 'Nenačteno, mimo tento soubor: {names}',
  errorOutside: 'Tento model potřebuje soubory, které v něm nejsou: {names}',
  errorDecoder: 'Tento model potřebuje dekodér, který není součástí: {names}',
  errorUnreadable: 'Tento model nelze přečíst',
  errorWebgl: 'Tento prohlížeč nedokáže zobrazit 3D modely (WebGL není k dispozici)',
  saveFailed: 'Tento model se nepodařilo uložit v tomto formátu',
} satisfies Record<keyof typeof en, string>
