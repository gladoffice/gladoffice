// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: '按角度旋转',
  rotateAngleField: '角度',
  rotateAngleHint: '正值顺时针旋转，负值逆时针旋转。',
  transform: '变换',
  adjustments: '调整',
  imageRotation: '图像旋转',
  ocrMenu: '文字识别（OCR）',
  ocrTitle: '文字识别',
  ocrLanguage: '语言',
  ocrArea: '区域',
  ocrAreaSelection: '所选区域',
  ocrAreaWhole: '整张图片',
  ocrRecognise: '识别',
  ocrRecognising: '正在识别文字…{percent}',
  ocrResult: '识别结果',
  ocrNothing: '未找到文字。',
  ocrFailed: '无法识别文字。请检查网络连接后重试。',
  ocrCopied: '已复制',
  ocrAddLayers: '添加为文字图层',
  aiFill: 'AI',
  aiFillHint: '用AI模型去除物体或瑕疵。首次使用时会下载模型（约14 MB）。',
  aiFillHintInApp: '用AI模型去除物体或瑕疵。',
  searchCommands: '搜索命令',
  regions: 'Move between the top bar and the editor',
} satisfies Record<keyof typeof en, string>
