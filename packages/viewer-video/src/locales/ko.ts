// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  video: '동영상',
  play: '재생',
  pause: '일시 중지',
  frameBack: '이전 프레임',
  frameForward: '다음 프레임',
  position: '재생 위치',
  speed: '속도',
  volume: '볼륨',
  mute: '음소거',
  unmute: '음소거 해제',
  fullScreen: '전체 화면',
  exitFullScreen: '전체 화면 종료',
  markStart: '시작 지점 설정',
  markEnd: '종료 지점 설정',
  clearPart: '구간 지우기',
  part: '구간 {start} – {end}',
  saveFrame: '프레임을 PNG로 저장',
  editFrame: '이미지에서 프레임 편집',
  cannotPlay: '이 브라우저에서는 이 동영상을 재생할 수 없습니다',
  damaged: 'This file looks damaged or is not a video',
  noPicture: "This browser cannot show this video's picture; the sound still plays",
  noPictureSilent: "This browser cannot show this video's picture",
  saveFailed: '이 동영상을 이 형식으로 저장할 수 없습니다',
  noSound:
    '이 브라우저에서는 {format}의 오디오를 인코딩할 수 없습니다. 저장된 동영상에는 오디오가 없습니다',
  scaledDown:
    '이 브라우저에서는 이 동영상 크기로 {format}을(를) 인코딩할 수 없습니다. {width} × {height}(으)로 저장되었습니다',
} satisfies Record<keyof typeof en, string>
