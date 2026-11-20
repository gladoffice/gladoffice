// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'Pivoter d’un angle',
  rotateAngleField: 'Angle',
  rotateAngleHint:
    'Un angle positif donne une rotation dans le sens horaire, un angle négatif dans le sens inverse.',
  transform: 'Transformer',
  adjustments: 'Adjustments',
  imageRotation: 'Image rotation',
  searchCommands: 'Search commands',
} satisfies Record<keyof typeof en, string>
