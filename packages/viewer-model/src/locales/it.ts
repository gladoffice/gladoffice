// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  model: 'Modello 3D',
  editIn3d: "Modifica nell'editor 3D",
  resetView: 'Reimposta vista',
  wireframe: 'Fil di ferro',
  grid: 'Griglia',
  axes: 'Assi',
  size: 'Dimensioni {x} × {y} × {z}',
  triangles: 'Triangoli: {count}',
  vertices: 'Vertici: {count}',
  missing: 'Non caricati, esterni a questo file: {names}',
  errorOutside: 'Questo modello richiede file che non sono al suo interno: {names}',
  errorDecoder: 'Impossibile caricare il decoder {names}.',
  errorUnreadable: 'Impossibile leggere questo modello',
  errorWebgl: 'Questo browser non può mostrare modelli 3D (WebGL non è disponibile)',
  saveFailed: 'Impossibile salvare questo modello in questo formato',
} satisfies Record<keyof typeof en, string>
