// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'Girar con un ángulo personalizado',
  rotateAngleField: 'Ángulo',
  rotateAngleHint:
    'Un ángulo positivo gira en sentido horario y uno negativo en sentido antihorario.',
  transform: 'Transformar',
  adjustments: 'Adjustments',
  imageRotation: 'Image rotation',
  searchCommands: 'Search commands',
} satisfies Record<keyof typeof en, string>
