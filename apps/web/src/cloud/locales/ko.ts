// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  cloudGoOnAsk: 'Google Drive가 별도 창에서 열립니다.',
  cloudGoOn: '계속',
  cloudWaiting: 'Google 창에서 계속 진행하세요. 작업이 끝나면 창이 자동으로 닫힙니다.',
  cloudWaitingBrowser: 'Go on in your browser. When you are done there, come back here.',
  cloudOpenAgain: '창 다시 열기',
  cloudWindowDone: '완료했습니다. 이 창을 닫아도 됩니다.',
  cloudSaveWhere: 'Google Drive의 어디에 저장하시겠습니까?',
  cloudMyDrive: '내 드라이브',
  cloudChooseFolder: '폴더 선택…',
  cloudChanged:
    '여기에서 연 {name} 파일이 그사이 Google Drive에서 변경되었습니다. 내 버전으로 바꾸거나 사본으로 저장하시겠습니까?',
  cloudSaveCopy: '사본으로 저장',
  cloudKept: '변경 사항은 이 기기에 보관됩니다.',
  cloudError_offline: 'Google Drive에 연결할 수 없습니다. 네트워크 연결을 확인하세요.',
  'cloudError_signed-out': 'Google Drive에서 로그인이 거부되었습니다.',
  cloudError_gone: '파일이 Google Drive에 없거나 이 Google 계정으로 열 수 없습니다.',
  cloudError_denied: 'Google Drive에서 이 파일 또는 폴더에 대한 작업을 허용하지 않습니다.',
  cloudError_busy: 'Google Drive가 현재 요청을 처리할 수 없습니다. 몇 분 후 다시 시도하세요.',
  cloudError_full: '이 Google Drive에 저장 공간이 부족합니다.',
  'cloudError_google-format':
    'Google 문서입니다. Google Drive에서 Office 파일로 다운로드한 후 여세요.',
  'cloudError_too-large':
    '이 브라우저에서는 5 MB를 초과하는 파일을 Google Drive에 저장할 수 없습니다.',
  cloudError_unconfirmed: 'Google Drive에서 전체 파일을 받았는지 확인되지 않았습니다.',
  cloudError_failed: 'Google Drive에서 오류를 반환했습니다.',
} satisfies Record<keyof typeof en, string>
