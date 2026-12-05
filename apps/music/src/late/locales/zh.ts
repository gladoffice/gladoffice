// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  fitWidthUpTo100: '适应宽度（最高100%）',
  regions: '在顶栏与编辑器之间切换焦点',
  // Record melody (docs/spec/music/hum.md)
  humTitle: '录制旋律',
  humCountIn: '预备拍结束后开始唱：{beats}',
  humRecording: '正在录制。请唱出或哼出一条单声部旋律。',
  humLevel: '输入电平',
  humStop: '停止',
  humAnalysing: '正在识别旋律…',
  humSummary: '演唱调性：{key}；共{bars}小节、{notes}个音符',
  humPreview: '逐小节查看识别出的音符',
  humGrid: '网格',
  humEighths: '八分音符',
  humSixteenths: '十六分音符',
  humOctave: '八度',
  humOctaveDown: '降一个八度',
  humOctaveUp: '升一个八度',
  humAsSung: '保留原音高',
  humAsSungTooltip: '按演唱时的音高记谱，不将音符调整到调内音阶。',
  humToKey: '移至乐谱的调（{key}）',
  humInsert: '插入',
  humAgain: '重新录制',
  humDenied: '麦克风访问被拒绝。请在浏览器的网站设置中允许此网站使用麦克风，然后重试。',
  humNoMicrophone: '未找到麦克风。请连接麦克风后重试。',
  humUnsupported: '此浏览器不支持麦克风录音。',
  humNothing: '未识别到旋律。请稍微唱响一些，一次只唱或哼一个音。',
  humFailed: '无法录制旋律：{reason}',
  noteValues: 'Note values',
  noteValuesDouble: 'Double',
  noteValuesHalve: 'Halve',
  noteValuesTooShort:
    'Some notes are already as short as they can be written (64ths), so the note values cannot be halved.',
  noteValuesTuplet: 'A tuplet would cross a bar line. Change the tuplet first.',
  noteValuesRefused: 'The note values cannot be changed here.',
} satisfies Record<keyof typeof en, string>
