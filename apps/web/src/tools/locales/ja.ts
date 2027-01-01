// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'ツール',
  failed: 'ツールを開けませんでした：{error}',
  copy: 'コピー',
  copied: 'コピーしました',
  notCopied: 'ブラウザーがコピーを許可しませんでした。',
  files: 'ファイル',
  everyday: '日常のツール',
  'short_merge-pdf': 'PDFを結合',
  'short_compress-pictures': '画像を圧縮',
  'short_remove-background': '背景の削除',
  'short_picture-text': '画像からテキストを抽出',
  'short_recording-text': '録音を文字起こし',
  tool_calculator: '電卓',
  tool_qr: 'QRコード',
  tool_zones: 'タイムゾーン',
  tool_timer: 'タイマー',
  tool_dates: '日付',
  tool_units: '単位換算',
  tool_text: 'テキスト',
  about_calculator: '四則演算、パーセント、ローン計算',
  about_qr: 'QRコードの作成と読み取り',
  about_zones: '同じ瞬間の時刻を複数の都市で確認',
  about_timer: 'カウントダウンとストップウォッチ',
  about_dates: 'カレンダー、祝日、日数計算',
  about_units: '長さ、重さ、温度など',
  about_text: 'カウント、並べ替え、整形、比較',
  words_convert:
    'ファイル変換, 形式変換, フォーマット変換, ファイル形式を変える, 複数ファイル変換, まとめて変換, 一括ファイル変換',
  words_calculator:
    '計算機, 四則演算, パーセント, 割合, 割引, ローン, 住宅ローン, 利息, 金利, 毎月の返済額, わりびき',
  words_qr:
    'スキャン, コード読み取り, バーコード, カメラで読み取り, 画像から読み取り, wifiコード, wi-fi接続用qr, 連絡先qr, 名刺qr, vcard, よみとり',
  words_zones:
    '世界時計, 時差, 時差計算, 現地時刻, 今何時, 会議時間調整, せかいどけい, じさ, utc, gmt',
  words_timer:
    'ストップウォッチ, カウントダウン, アラーム, キッチンタイマー, ラップ計測, すとっぷうぉっち, かうんとだうん, 残り時間',
  words_dates:
    'カレンダー, 祝日, 休日, 国民の祝日, 年齢, 誕生日, 日数計算, 何日後, 営業日, 日付に日数を足す, しゅくじつ, ひづけけいさん',
  words_units:
    '単位変換, 長さ換算, 重さ換算, 温度換算, 面積換算, 体積換算, 速度換算, データ容量換算, インチ, センチ, キログラム, 華氏, 平方メートル, リットル, km/h, メガバイト',
  words_text:
    '単語数, 文字数, 文字カウント, 文章比較, テキスト比較, 差分, diff, 行の並べ替え, 重複行を削除, 大文字小文字変換, 大文字化, 小文字化, もじすう',
  'words_merge-pdf': 'pdf結合, pdf連結, pdf統合, pdfをまとめる, 複数pdfをひとつに',
  'words_compress-pictures':
    '画像圧縮, 写真圧縮, 画像軽量化, 写真の容量を減らす, 画像サイズ変更, 画像ファイルを小さく, jpeg圧縮, がぞうあっしゅく',
  'words_remove-background':
    '背景透過, 背景を消す, 写真切り抜き, 被写体を切り抜く, 人物切り抜き, 背景を透明に, きりぬき',
  'words_picture-text':
    'ocr, 文字認識, 写真から文字を抽出, 写真を文字に, スキャン画像をテキスト化, スキャンした文字を読み取る, もじにんしき',
  'words_recording-text':
    '音声ファイル文字起こし, 録音の書き起こし, 音声ファイルをテキスト化, 会議録音を文字に, mp3文字起こし, wav文字起こし',
} satisfies Record<keyof typeof en, string>
