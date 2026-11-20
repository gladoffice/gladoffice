// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'Повернуть на заданный угол',
  rotateAngleField: 'Угол',
  rotateAngleHint: 'Положительный угол — поворот по часовой стрелке, отрицательный — против.',
  transform: 'Преобразовать',
  adjustments: 'Adjustments',
  imageRotation: 'Image rotation',
  searchCommands: 'Search commands',
  transformHint: 'Перетащите угол — искажение, Shift+перетаскивание — масштаб, перетащите внутри — перемещение',
  textHint: 'Введите текст и нажмите Ctrl+Ввод или щёлкните вне поля',
  copyPressKeys: 'Здесь нельзя записать в буфер обмена. Нажмите вместо этого {keys}.',
  removingBackground: 'Удаление фона…',
  magneticHint: 'Щёлкните для начала, ведите вдоль края; двойной щелчок или Ввод замыкает контур',
  penHint: 'Щёлкайте, чтобы добавлять точки, тяните для плавных; щёлкните первую точку, чтобы замкнуть',
  warpHint: 'Перетащите точку, чтобы изогнуть изображение; Ввод применяет, Esc отменяет',
  sampleAllLayers: 'Образец со всех слоёв',
  swapSides: 'Поменять ширину и высоту',
  foregroundToTransparent: 'Основной в прозрачный',
  batchFailed: 'Не удалось экспортировать изображения: {error}',
  batchProgress: '{current} из {total}',
} satisfies Record<keyof typeof en, string>
