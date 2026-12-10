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
  damaged: '파일이 손상되었거나 동영상 파일이 아닌 것 같습니다',
  noPicture: '이 브라우저에서는 동영상의 화면을 표시할 수 없지만 소리는 재생됩니다',
  noPictureSilent: '이 브라우저에서는 동영상의 화면을 표시할 수 없습니다',
  saveFailed: '이 동영상을 이 형식으로 저장할 수 없습니다',
  noSound:
    '이 브라우저에서는 {format}의 오디오를 인코딩할 수 없습니다. 저장된 동영상에는 오디오가 없습니다',
  scaledDown:
    '이 브라우저에서는 이 동영상 크기로 {format}을(를) 인코딩할 수 없습니다. {width} × {height}(으)로 저장되었습니다',
  // English until translated
  opusSound:
    '이 브라우저는 AAC로 인코딩할 수 없어 오디오는 Opus 형식으로 저장됩니다. 일부 플레이어나 앱에서는 재생되지 않을 수 있습니다',
  installAdvice:
    'MP4(H.264 및 AAC) 지원을 추가하려면 터미널에서 {command} 명령을 실행한 다음 GladOffice를 다시 시작하세요.',
  installAdviceGeneric:
    'MP4(H.264 및 AAC) 지원을 추가하려면 배포판에서 제공하는 GStreamer Bad 플러그인을 설치한 다음 GladOffice를 다시 시작하세요.',
} satisfies Record<keyof typeof en, string>
