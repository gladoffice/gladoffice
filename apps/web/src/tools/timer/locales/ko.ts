// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  countdown: '카운트다운',
  stopwatch: '스톱워치',
  timer: '타이머',
  hours: '시간',
  minutes: '분',
  seconds: '초',
  start: '시작',
  pause: '일시 정지',
  goOn: '계속',
  startOver: '다시 시작',
  moreTime: '{time} 추가',
  stopSound: '소리 끄기',
  remove: '이 타이머 제거',
  endsAt: '{time}에 종료',
  paused: '일시 정지됨',
  over: '시간이 다 됐습니다',
  sound: '종료음',
  notification: '종료 알림',
  notificationBlocked:
    'GladOffice의 알림이 꺼져 있습니다. 브라우저나 컴퓨터 설정에서 알림을 허용할 수 있습니다.',
  fullScreen: '전체 화면',
  leaveFullScreen: '전체 화면 나가기',
  stop: '정지',
  lap: '랩',
  laps: '랩 기록',
  lapTime: '시간',
  total: '합계',
  reset: '초기화',
} satisfies Record<keyof typeof en, string>
