// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'Повернуть на заданный угол',
  rotateAngleField: 'Угол',
  rotateAngleHint: 'Положительный угол — поворот по часовой стрелке, отрицательный — против.',
  transform: 'Преобразовать',
} satisfies Record<keyof typeof en, string>
