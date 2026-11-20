// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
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
} satisfies Record<keyof typeof en, string>
