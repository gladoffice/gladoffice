// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  model: '3D-Modell',
  editIn3d: 'Im 3D-Editor bearbeiten',
  resetView: 'Ansicht zurücksetzen',
  wireframe: 'Drahtgitter',
  grid: 'Raster',
  axes: 'Achsen',
  size: 'Größe {x} × {y} × {z}',
  triangles: 'Dreiecke: {count}',
  vertices: 'Eckpunkte: {count}',
  missing: 'Nicht geladen, außerhalb dieser Datei: {names}',
  errorOutside: 'Dieses Modell benötigt Dateien, die nicht darin enthalten sind: {names}',
  errorDecoder: 'Der Decoder {names} konnte nicht geladen werden.',
  errorUnreadable: 'Dieses Modell kann nicht gelesen werden',
  errorWebgl: 'Dieser Browser kann keine 3D-Modelle anzeigen (WebGL ist nicht verfügbar)',
  saveFailed: 'Dieses Modell konnte nicht in diesem Format gespeichert werden',
} satisfies Record<keyof typeof en, string>
