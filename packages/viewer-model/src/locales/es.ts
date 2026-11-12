// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  model: 'Modelo 3D',
  editIn3d: 'Edit in 3D editor',
  resetView: 'Restablecer vista',
  wireframe: 'Malla',
  grid: 'Cuadrícula',
  axes: 'Ejes',
  size: 'Tamaño {x} × {y} × {z}',
  triangles: 'Triángulos: {count}',
  vertices: 'Vértices: {count}',
  missing: 'No cargado, fuera de este archivo: {names}',
  errorOutside: 'Este modelo necesita archivos que no están incluidos en él: {names}',
  errorDecoder: 'Este modelo necesita un decodificador que no está incluido: {names}',
  errorUnreadable: 'No se puede leer este modelo',
  errorWebgl: 'Este navegador no puede mostrar modelos 3D (WebGL no está disponible)',
  saveFailed: 'No se pudo guardar este modelo en este formato',
} satisfies Record<keyof typeof en, string>
