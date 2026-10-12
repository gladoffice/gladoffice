// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { zh } from './zh'

export const zhTW = {
  aiOpenAssistant: '開啟 AI 助手',
  aiAskBtn: 'AI 修改',
  aiCheckBtn: 'AI 校驗',
  aiCheckPrompt:
    '檢查這個表格的問題:1) 公式錯誤(#REF!、#DIV/0! 等)、參照範圍沒涵蓋全部資料、合計列漏加欄位;2) 同一欄數字和文字混用、日期格式不一致、明顯的異常值和重複列;3) 合計與明細對不上、百分比加總不是 100% 等結構問題。列出發現的問題並提出修復建議',
  aiAnalyzeBtn: 'AI 分析',
  aiAnalyzePrompt: '分析這個表格的資料,總結關鍵發現、趨勢和異常',
  aiComposerPlaceholder: '讓 AI 分析或修改這個活頁簿…',
  aiSend: '傳送',
  aiCancel: '取消',
  aiToolWorkbookContext: '讀取工作表資訊',
  aiToolReadRange: '讀取範圍',
  aiToolReadRangeOf: '讀取範圍 {range}',
  aiToolAggregate: '統計範圍',
  aiToolAggregateOf: '統計範圍 {range}',
  aiToolLoadGuide: '載入指南',
  aiToolLoadGuideOf: '載入指南 {names}',
  aiToolReadFormats: '讀取格式',
  aiToolReadFormatsOf: '讀取格式 {range}',
  aiToolSheetFeatures: '讀取工作表功能狀態',
  aiToolReadCells: '讀取儲存格',
  aiToolReadCellsCount: '讀取 {count} 個儲存格',
  aiToolPropose: '產生變更預覽',
  aiToolCreateDocument: '建立新檔案',
  aiToolFindCells: '尋找儲存格',
  aiToolFindCellsOf: '尋找 "{query}"（{count} 筆相符）',
  aiToolFindErrors: '掃描公式錯誤（{count} 筆）',
  aiToolSelectRange: '選取範圍',
  aiToolSelectRangeOf: '選取 {range}',
  aiToolTracePrecedents: '追蹤前導參照',
  aiToolTracePrecedentsOf: '追蹤 {address} 的前導參照',
  aiToolTraceDependents: '追蹤從屬參照',
  aiToolTraceDependentsOf: '追蹤 {address} 的從屬參照（{count} 處）',
} satisfies Record<keyof typeof zh, string>
