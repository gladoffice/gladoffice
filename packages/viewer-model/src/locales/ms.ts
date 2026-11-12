// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  model: 'Model 3D',
  editIn3d: 'Edit in 3D editor',
  resetView: 'Tetapkan semula paparan',
  wireframe: 'Rangka dawai',
  grid: 'Grid',
  axes: 'Paksi',
  size: 'Saiz {x} × {y} × {z}',
  triangles: 'Segi tiga: {count}',
  vertices: 'Bucu: {count}',
  missing: 'Tidak dimuatkan, berada di luar fail ini: {names}',
  errorOutside: 'Model ini memerlukan fail yang tiada di dalamnya: {names}',
  errorDecoder: 'Model ini memerlukan penyahkod yang tidak disertakan: {names}',
  errorUnreadable: 'Model ini tidak dapat dibaca',
  errorWebgl: 'Pelayar ini tidak dapat memaparkan model 3D (WebGL tidak tersedia)',
  saveFailed: 'Model ini tidak dapat disimpan dalam format ini',
} satisfies Record<keyof typeof en, string>
