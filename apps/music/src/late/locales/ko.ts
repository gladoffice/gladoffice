// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  fitWidthUpTo100: '너비에 맞춤(최대 100%)',
  regions: '상단 표시줄과 편집기 사이에서 포커스 이동',
  // Record melody (docs/spec/music/hum.md)
  humTitle: '멜로디 녹음',
  humCountIn: '카운트인이 끝나면 노래하세요: {beats}',
  humRecording: '녹음 중입니다. 한 가락만 노래하거나 흥얼거리세요.',
  humLevel: '입력 레벨',
  humStop: '정지',
  humAnalysing: '멜로디 분석 중…',
  humSummary: '노래한 조: {key}, {bars}마디에 음표 {notes}개',
  humPreview: '마디별로 인식한 음표',
  humGrid: '격자',
  humEighths: '8분음표',
  humSixteenths: '16분음표',
  humOctave: '옥타브',
  humOctaveDown: '한 옥타브 내리기',
  humOctaveUp: '한 옥타브 올리기',
  humAsSung: '부른 음높이',
  humAsSungTooltip: '음계에 맞춰 바꾸지 않고 노래한 음높이 그대로 음표를 입력합니다.',
  humToKey: '악보의 조({key})로 조옮김',
  humInsert: '삽입',
  humAgain: '다시 녹음',
  humDenied:
    '마이크 사용이 거부되었습니다. 브라우저의 사이트 설정에서 이 사이트의 마이크 사용을 허용한 다음 다시 시도하세요.',
  humNoMicrophone: '마이크를 찾을 수 없습니다. 마이크를 연결하고 다시 시도하세요.',
  humUnsupported: '이 브라우저에서는 마이크로 녹음할 수 없습니다.',
  humNothing: '멜로디가 들리지 않습니다. 조금 더 크게, 한 번에 한 음씩 노래하거나 흥얼거리세요.',
  humFailed: '멜로디를 녹음할 수 없습니다: {reason}',
  noteValues: 'Note values',
  noteValuesDouble: 'Double',
  noteValuesHalve: 'Halve',
  noteValuesTooShort:
    'Some notes are already as short as they can be written (64ths), so the note values cannot be halved.',
  noteValuesTuplet: 'A tuplet would cross a bar line. Change the tuplet first.',
  noteValuesRefused: 'The note values cannot be changed here.',
} satisfies Record<keyof typeof en, string>
