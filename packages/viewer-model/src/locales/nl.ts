// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  model: '3D-model',
  editIn3d: 'Edit in 3D editor',
  resetView: 'Weergave herstellen',
  wireframe: 'Draadmodel',
  grid: 'Raster',
  axes: 'Assen',
  size: 'Grootte {x} × {y} × {z}',
  triangles: 'Driehoeken: {count}',
  vertices: 'Hoekpunten: {count}',
  missing: 'Niet geladen, buiten dit bestand: {names}',
  errorOutside: 'Dit model heeft bestanden nodig die er niet in zitten: {names}',
  errorDecoder: 'Dit model heeft een decoder nodig die niet is meegeleverd: {names}',
  errorUnreadable: 'Dit model kan niet worden gelezen',
  errorWebgl: 'Deze browser kan geen 3D-modellen weergeven (WebGL is niet beschikbaar)',
  saveFailed: 'Dit model kan niet in dit formaat worden opgeslagen',
} satisfies Record<keyof typeof en, string>
