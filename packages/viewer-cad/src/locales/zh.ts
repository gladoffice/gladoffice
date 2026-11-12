// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  drawing: '图纸',
  fit: '适应',
  zoomIn: '放大',
  zoomOut: '缩小',
  layers: '图层',
  lightGround: '浅色背景',
  darkGround: '深色背景',
  errorTooLarge: '此图纸太大，无法显示',
  errorUnreadable: '此文件不是GladOffice可读取的DXF图纸',
  saveFailed: '无法以此格式保存此图纸',
  pdfTextLeftOut: '部分文字使用了PDF字体无法写入的字符，已省略',
} satisfies Record<keyof typeof en, string>
