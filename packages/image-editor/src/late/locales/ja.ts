// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: '角度を指定して回転',
  rotateAngleField: '角度',
  rotateAngleHint: '正の値は時計回り、負の値は反時計回りに回転します。',
  transform: '変形',
  adjustments: 'Adjustments',
  imageRotation: 'Image rotation',
  searchCommands: 'Search commands',
} satisfies Record<keyof typeof en, string>
