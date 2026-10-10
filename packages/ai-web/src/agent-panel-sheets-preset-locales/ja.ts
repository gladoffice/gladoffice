// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: copied verbatim from apps/sheets/src/renderer/i18n/{ai,app}/ja.ts.
import type { AgentPanelSheetsPresetStrings } from '../agent-panel-sheets-preset-strings'

export default {
  'sheets.check': {
    label: 'AI チェック',
    prompt:
      'このシートの問題をチェックしてください:1) 数式エラー(#REF!、#DIV/0! など)、データ全体をカバーしていない参照範囲、合計行の列漏れ;2) 同じ列での数値と文字列の混在、日付形式の不統一、明らかな外れ値や重複行;3) 合計と明細の不一致、パーセント列の合計が100%にならないなどの構造的な問題。見つかった問題を挙げて修正案を提示してください',
  },
  'sheets.analyze': {
    label: 'AI 分析',
    prompt: 'このシートのデータを分析し、主な発見・傾向・異常値をまとめてください',
  },
  'sheets.translate': {
    label: '翻訳',
    prompt: '選択範囲のテキストを{language}に翻訳し、訳文を元のセルに書き戻してください。',
  },
} satisfies AgentPanelSheetsPresetStrings
