// SPDX-License-Identifier: Apache-2.0
// The groups of the motion picker: their order and labels.

/** where the picker lists an entry */
export type MotionGroup =
  | 'entrance'
  | 'text'
  | 'emphasis'
  | 'exit'
  | 'loop'
  | 'material'
  | 'data'
  | 'humour'
  | 'web'
  | 'path'
  | 'media'
  | 'camera'
  | 'transition'

/** the order of groups in the picker */
export const GROUP_ORDER: readonly MotionGroup[] = [
  'entrance',
  'text',
  'data',
  'emphasis',
  'exit',
  'loop',
  'material',
  'humour',
  'web',
  'path',
  'media',
  'camera',
  'transition',
]

export const GROUP_LABEL: Readonly<Record<MotionGroup, string>> = {
  entrance: 'Entrance',
  text: 'Text',
  emphasis: 'Emphasis',
  exit: 'Exit',
  loop: 'Loops',
  material: 'Handmade and material',
  data: 'Charts and data',
  humour: 'Humor',
  web: 'Scroll & hover',
  path: 'Motion paths',
  media: 'Media',
  camera: 'Camera',
  transition: 'Page transition',
}
