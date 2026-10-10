// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: copied verbatim from apps/sheets/src/renderer/i18n/{ai,app}/zh-TW.ts.
import type { AgentPanelSheetsPresetStrings } from '../agent-panel-sheets-preset-strings'

export default {
  'sheets.check': {
    label: 'AI 校驗',
    prompt:
      '檢查這個表格的問題:1) 公式錯誤(#REF!、#DIV/0! 等)、參照範圍沒涵蓋全部資料、合計列漏加欄位;2) 同一欄數字和文字混用、日期格式不一致、明顯的異常值和重複列;3) 合計與明細對不上、百分比加總不是 100% 等結構問題。列出發現的問題並提出修復建議',
  },
  'sheets.analyze': {
    label: 'AI 分析',
    prompt: '分析這個表格的資料,總結關鍵發現、趨勢和異常',
  },
  'sheets.translate': {
    label: '翻譯',
    prompt: '把目前選取範圍的文字翻譯成{language},並把譯文寫回原儲存格。',
  },
} satisfies AgentPanelSheetsPresetStrings
