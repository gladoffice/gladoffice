// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  sections: 'フォントの表示',
  info: '情報',
  sample: 'サンプル',
  glyphs: 'グリフ',
  family: 'ファミリー',
  style: 'スタイル',
  version: 'バージョン',
  designer: 'デザイナー',
  license: 'ライセンス',
  glyphCount: 'グリフ',
  unitsPerEm: 'EMあたりの単位数',
  scripts: '文字体系',
  axes: 'バリアブル軸',
  sampleText: 'サンプルテキスト',
  sampleDefault: 'いろはにほへと ちりぬるを わかよたれそ',
  noGlyphs: 'このフォントには対応する文字がありません。',
  copied: '{char}をコピーしました',
  unknown: 'このファイルはGladOfficeで読み込めるフォントではありません。',
  collection: 'フォントコレクションには対応していません。',
  corrupt: 'フォントが破損しているため読み込めません。',
} satisfies Record<keyof typeof en, string>
