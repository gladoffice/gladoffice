// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  model: 'Model 3D',
  editIn3d: 'Edit in 3D editor',
  resetView: 'Resetuj widok',
  wireframe: 'Siatka',
  grid: 'Kratka',
  axes: 'Osie',
  size: 'Rozmiar {x} × {y} × {z}',
  triangles: 'Trójkąty: {count}',
  vertices: 'Wierzchołki: {count}',
  missing: 'Nie załadowano, poza tym plikiem: {names}',
  errorOutside: 'Ten model wymaga plików, których w nim nie ma: {names}',
  errorDecoder: 'Ten model wymaga dekodera, który nie jest dołączony: {names}',
  errorUnreadable: 'Nie można odczytać tego modelu',
  errorWebgl: 'Ta przeglądarka nie może wyświetlać modeli 3D (WebGL jest niedostępny)',
  saveFailed: 'Nie można zapisać tego modelu w tym formacie',
} satisfies Record<keyof typeof en, string>
