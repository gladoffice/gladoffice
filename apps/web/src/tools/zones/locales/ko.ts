// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  date: '날짜',
  chooseDate: '날짜 선택',
  previousMonth: '이전 달',
  nextMonth: '다음 달',
  time: '{city} 시각',
  now: '지금',
  copy: '선택한 순간의 모든 도시 시각 복사',
  add: '도시, 국가 또는 지역 추가',
  nothingFound: '도시를 찾을 수 없습니다. 근처의 더 큰 도시나 해당 국가 또는 지역을 검색하세요.',
  yourTime: '내 시각',
  remove: '{city} 제거',
  workingHours: '근무 시간: {from}~{to}',
  everyone: '모든 도시의 공통 근무 시간',
  nobody: '모든 도시의 근무 시간이 겹치는 때가 없습니다.',
  forward: '{date}에 시계를 {time} 앞으로 돌립니다',
  back: '{date}에 시계를 {time} 뒤로 돌립니다',
} satisfies Record<keyof typeof en, string>
