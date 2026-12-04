// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  fitWidthUpTo100: '幅に合わせる（最大100%）',
  regions: '上部バーとエディターの間でフォーカスを移動',
  // Record melody (docs/spec/music/hum.md)
  humTitle: 'メロディを録音',
  humCountIn: 'カウントインの後に歌ってください：{beats}',
  humRecording: '録音中です。メロディを単音で歌うか、ハミングしてください。',
  humLevel: '入力レベル',
  humStop: '停止',
  humAnalysing: 'メロディを解析中…',
  humSummary: '歌った調：{key}、{bars}小節に音符{notes}個',
  humPreview: '小節ごとに聴き取った音符',
  humGrid: 'グリッド',
  humEighths: '8分音符',
  humSixteenths: '16分音符',
  humOctave: 'オクターブ',
  humOctaveDown: '1オクターブ下げる',
  humOctaveUp: '1オクターブ上げる',
  humAsSung: '歌った音高のまま',
  humAsSungTooltip: '調の音階に合わせず、歌った音の高さのまま記譜します。',
  humToKey: '楽譜の調（{key}）に移調',
  humInsert: '挿入',
  humAgain: '録音し直す',
  humDenied:
    'マイクの使用が許可されていません。ブラウザーのサイト設定でこのサイトのマイク使用を許可し、もう一度お試しください。',
  humNoMicrophone: 'マイクが見つかりません。マイクを接続し、もう一度お試しください。',
  humUnsupported: 'このブラウザーではマイクで録音できません。',
  humNothing:
    'メロディを聴き取れませんでした。もう少し大きな声で、一音ずつ歌うかハミングしてください。',
  humFailed: 'メロディを録音できませんでした：{reason}',
  noteValues: 'Note values',
  noteValuesDouble: 'Double',
  noteValuesHalve: 'Halve',
  noteValuesTooShort:
    'Some notes are already as short as they can be written (64ths), so the note values cannot be halved.',
  noteValuesTuplet: 'A tuplet would cross a bar line. Change the tuplet first.',
  noteValuesRefused: 'The note values cannot be changed here.',
} satisfies Record<keyof typeof en, string>
