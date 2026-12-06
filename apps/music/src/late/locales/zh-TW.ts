// SPDX-License-Identifier: Apache-2.0
// Generated from zh.ts by tools/zh-tw.mjs; do not edit.
import type { en } from './en'

export default {
  fitWidthUpTo100: '適應寬度（最高100%）',
  regions: '在頂欄與編輯器之間切換焦點',
  // Record melody (docs/spec/music/hum.md)
  humTitle: '錄製旋律',
  humCountIn: '預備拍結束後開始唱：{beats}',
  humRecording: '正在錄製。請唱出或哼出一條單聲部旋律。',
  humLevel: '輸入電平',
  humStop: '停止',
  humAnalysing: '正在識別旋律…',
  humSummary: '演唱調性：{key}；共{bars}小節、{notes}個音符',
  humPreview: '逐小節檢視識別出的音符',
  humGrid: '網格',
  humEighths: '八分音符',
  humSixteenths: '十六分音符',
  humOctave: '八度',
  humOctaveDown: '降一個八度',
  humOctaveUp: '升一個八度',
  humAsSung: '保留原音高',
  humAsSungTooltip: '按演唱時的音高記譜，不將音符調整到調內音階。',
  humToKey: '移至樂譜的調（{key}）',
  humInsert: '插入',
  humAgain: '重新錄製',
  humDenied: '麥克風存取被拒絕。請在瀏覽器的網站設定中允許此網站使用麥克風，然後重試。',
  humNoMicrophone: '未找到麥克風。請連線麥克風後重試。',
  humUnsupported: '此瀏覽器不支援麥克風錄音。',
  humNothing: '未識別到旋律。請稍微唱響一些，一次只唱或哼一個音。',
  humFailed: '無法錄製旋律：{reason}',
  noteValues: '音符時值',
  noteValuesDouble: '加倍',
  noteValuesHalve: '減半',
  noteValuesTooShort: '部分音符已是能記寫的最短時值（64分音符），無法再將音符時值減半。',
  noteValuesTuplet: '連音組會跨過小節線。請先調整連音組。',
  noteValuesRefused: '此處無法變更音符時值。',
} satisfies Record<keyof typeof en, string>
