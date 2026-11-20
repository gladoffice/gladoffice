// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: '按角度旋转',
  rotateAngleField: '角度',
  rotateAngleHint: '正值顺时针旋转，负值逆时针旋转。',
  transform: '变换',
  adjustments: 'Adjustments',
  imageRotation: 'Image rotation',
  searchCommands: 'Search commands',
  transformHint: '拖动角点可变形，按住Shift拖动可缩放，在框内拖动可移动',
  textHint: '输入文字，然后按Ctrl+Enter或在外部单击',
  copyPressKeys: '此处无法写入剪贴板。请改按{keys}。',
  removingBackground: '正在去背景…',
  magneticHint: '单击开始，沿边缘移动，双击或按Enter闭合',
  penHint: '单击添加锚点，拖动可得到平滑锚点；单击第一个锚点即可闭合',
  warpHint: '拖动控制点可弯曲图片；按Enter应用，按Esc取消',
  sampleAllLayers: '对所有图层取样',
  swapSides: '互换宽度和高度',
  foregroundToTransparent: '前景到透明',
  batchFailed: '无法导出图片：{error}',
  batchProgress: '{current}/{total}',
} satisfies Record<keyof typeof en, string>
