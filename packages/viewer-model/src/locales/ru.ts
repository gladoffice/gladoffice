// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  model: '3D-модель',
  editIn3d: 'Edit in 3D editor',
  resetView: 'Сбросить вид',
  wireframe: 'Каркас',
  grid: 'Сетка',
  axes: 'Оси',
  size: 'Размер {x} × {y} × {z}',
  triangles: 'Треугольники: {count}',
  vertices: 'Вершины: {count}',
  missing: 'Не загружено, находится вне этого файла: {names}',
  errorOutside: 'Для этой модели нужны файлы, которых в ней нет: {names}',
  errorDecoder: 'Для этой модели нужен декодер, который не входит в состав: {names}',
  errorUnreadable: 'Не удалось прочитать эту модель',
  errorWebgl: 'Этот браузер не может показывать 3D-модели (WebGL недоступен)',
  saveFailed: 'Не удалось сохранить эту модель в таком формате',
} satisfies Record<keyof typeof en, string>
