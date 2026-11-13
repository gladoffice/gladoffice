// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  model: '3Dモデル',
  editIn3d: '3Dエディターで編集',
  resetView: 'ビューをリセット',
  wireframe: 'ワイヤーフレーム',
  grid: 'グリッド',
  axes: '軸',
  size: 'サイズ: {x} × {y} × {z}',
  triangles: '三角形: {count}',
  vertices: '頂点: {count}',
  missing: 'このファイル外にあるため読み込まれていません: {names}',
  errorOutside: 'このモデルには、ファイル内にないファイルが必要です: {names}',
  errorDecoder: '{names}デコーダーを読み込めませんでした。',
  errorUnreadable: 'このモデルを読み込めません',
  errorWebgl: 'このブラウザーでは3Dモデルを表示できません(WebGLが利用できません)',
  saveFailed: 'このモデルをこの形式で保存できませんでした',
} satisfies Record<keyof typeof en, string>
