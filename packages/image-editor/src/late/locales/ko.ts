// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: '지정한 각도로 회전',
  rotateAngleField: '각도',
  rotateAngleHint: '양수는 시계 방향, 음수는 시계 반대 방향으로 회전합니다.',
  transform: '변형',
  adjustments: 'Adjustments',
  imageRotation: 'Image rotation',
  searchCommands: 'Search commands',
  transformHint: '모서리를 드래그해 비틀기, Shift+드래그로 크기 조절, 안쪽을 드래그해 이동',
  textHint: '텍스트를 입력한 뒤 Ctrl+Enter를 누르거나 바깥을 클릭하세요',
  copyPressKeys: '여기서는 클립보드에 쓸 수 없습니다. 대신 {keys}를 누르세요.',
  removingBackground: '배경을 제거하는 중…',
  magneticHint: '클릭하여 시작하고 가장자리를 따라 이동, 더블클릭 또는 Enter로 닫기',
  penHint: '클릭하여 점을 추가하고, 드래그하여 부드러운 점을 만들며, 첫 번째 점을 클릭하여 닫기',
  warpHint: '점을 드래그하여 이미지를 구부립니다. Enter로 적용, Esc로 취소',
  sampleAllLayers: '모든 레이어 샘플링',
  swapSides: '너비와 높이 바꾸기',
  foregroundToTransparent: '전경색에서 투명으로',
  batchFailed: '이미지를 내보내지 못했습니다: {error}',
  batchProgress: '{current}/{total}',
} satisfies Record<keyof typeof en, string>
