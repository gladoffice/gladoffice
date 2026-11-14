// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  model: 'Modelo 3D',
  editIn3d: 'Editar en el editor 3D',
  resetView: 'Restablecer vista',
  wireframe: 'Malla',
  grid: 'Cuadrícula',
  axes: 'Ejes',
  size: 'Tamaño {x} × {y} × {z}',
  triangles: 'Triángulos: {count}',
  vertices: 'Vértices: {count}',
  missing: 'No cargado, fuera de este archivo: {names}',
  errorOutside: 'Este modelo necesita archivos que no están incluidos en él: {names}',
  errorDecoder: 'No se pudo cargar el decodificador {names}.',
  errorUnreadable: 'No se puede leer este modelo',
  errorWebgl: 'Este navegador no puede mostrar modelos 3D (WebGL no está disponible)',
  saveFailed: 'No se pudo guardar este modelo en este formato',
} satisfies Record<keyof typeof en, string>
