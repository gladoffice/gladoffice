// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  model: 'Modello 3D',
  editIn3d: 'Edit in 3D editor',
  resetView: 'Reimposta vista',
  wireframe: 'Wireframe',
  grid: 'Griglia',
  axes: 'Assi',
  size: 'Dimensioni {x} × {y} × {z}',
  triangles: 'Triangoli: {count}',
  vertices: 'Vertici: {count}',
  missing: 'Non caricati, esterni a questo file: {names}',
  errorOutside: 'Questo modello richiede file che non sono al suo interno: {names}',
  errorDecoder: 'Questo modello richiede un decodificatore non incluso: {names}',
  errorUnreadable: 'Impossibile leggere questo modello',
  errorWebgl: 'Questo browser non può mostrare modelli 3D (WebGL non è disponibile)',
  saveFailed: 'Impossibile salvare questo modello in questo formato',
} satisfies Record<keyof typeof en, string>
