// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  drawing: '図面',
  fit: '全体表示',
  zoomIn: '拡大',
  zoomOut: '縮小',
  layers: 'レイヤー',
  lightGround: '明るい背景',
  darkGround: '暗い背景',
  errorTooLarge: 'この図面は大きすぎて表示できません',
  errorUnreadable: 'このファイルはGladOfficeで読み取れるDXF図面ではありません',
  saveFailed: 'この図面をこの形式で保存できませんでした',
  pdfTextLeftOut: 'PDFフォントで書き込めない文字を含む一部のテキストは省略されました',
} satisfies Record<keyof typeof en, string>
