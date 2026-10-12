// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { zh } from './zh'

export const ja = {
  aiOpenAssistant: 'AI アシスタントを開く',
  aiAskBtn: 'AI に修正依頼',
  aiCheckBtn: 'AI チェック',
  aiCheckPrompt:
    'このシートの問題をチェックしてください:1) 数式エラー(#REF!、#DIV/0! など)、データ全体をカバーしていない参照範囲、合計行の列漏れ;2) 同じ列での数値と文字列の混在、日付形式の不統一、明らかな外れ値や重複行;3) 合計と明細の不一致、パーセント列の合計が100%にならないなどの構造的な問題。見つかった問題を挙げて修正案を提示してください',
  aiAnalyzeBtn: 'AI 分析',
  aiAnalyzePrompt: 'このシートのデータを分析し、主な発見・傾向・異常値をまとめてください',
  aiComposerPlaceholder: 'AI にこのブックの分析や変更を依頼…',
  aiSend: '送信',
  aiCancel: 'キャンセル',
  aiToolWorkbookContext: 'ブック情報を読み取り',
  aiToolReadRange: '範囲を読み取り',
  aiToolReadRangeOf: '範囲 {range} を読み取り',
  aiToolAggregate: '範囲を集計',
  aiToolAggregateOf: '範囲 {range} を集計',
  aiToolLoadGuide: 'ガイドを読み込み',
  aiToolLoadGuideOf: 'ガイド {names} を読み込み',
  aiToolReadFormats: '書式を読み取り',
  aiToolReadFormatsOf: '書式 {range} を読み取り',
  aiToolSheetFeatures: 'シート機能の状態を読み取り',
  aiToolReadCells: 'セルを読み取り',
  aiToolReadCellsCount: 'セル {count} 個を読み取り',
  aiToolPropose: '変更プレビューを生成',
  aiToolCreateDocument: '新規ファイルを作成',
  aiToolFindCells: 'セルを検索',
  aiToolFindCellsOf: '「{query}」を検索（{count} 件一致）',
  aiToolFindErrors: '数式エラーをスキャン（{count} 件）',
  aiToolSelectRange: '範囲を選択',
  aiToolSelectRangeOf: '{range} を選択',
  aiToolTracePrecedents: '参照元をトレース',
  aiToolTracePrecedentsOf: '{address} の参照元をトレース',
  aiToolTraceDependents: '参照先をトレース',
  aiToolTraceDependentsOf: '{address} の参照先をトレース（{count} 件）',
} satisfies Record<keyof typeof zh, string>
