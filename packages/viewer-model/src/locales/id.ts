// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  model: 'Model 3D',
  editIn3d: 'Edit in 3D editor',
  resetView: 'Atur ulang tampilan',
  wireframe: 'Wireframe',
  grid: 'Kisi',
  axes: 'Sumbu',
  size: 'Ukuran {x} × {y} × {z}',
  triangles: 'Segitiga: {count}',
  vertices: 'Titik sudut: {count}',
  missing: 'Tidak dimuat, berada di luar file ini: {names}',
  errorOutside: 'Model ini memerlukan file yang tidak ada di dalamnya: {names}',
  errorDecoder: 'Model ini memerlukan dekoder yang tidak disertakan: {names}',
  errorUnreadable: 'Model ini tidak dapat dibaca',
  errorWebgl: 'Browser ini tidak dapat menampilkan model 3D (WebGL tidak tersedia)',
  saveFailed: 'Model ini tidak dapat disimpan dalam format ini',
} satisfies Record<keyof typeof en, string>
