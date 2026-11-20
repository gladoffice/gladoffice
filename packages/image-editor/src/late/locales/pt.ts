// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'Girar em ângulo personalizado',
  rotateAngleField: 'Ângulo',
  rotateAngleHint:
    'Use um valor positivo para girar no sentido horário e um negativo para girar no sentido anti-horário.',
  transform: 'Transformar',
  adjustments: 'Adjustments',
  imageRotation: 'Image rotation',
  searchCommands: 'Search commands',
} satisfies Record<keyof typeof en, string>
