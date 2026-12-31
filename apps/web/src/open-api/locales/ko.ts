// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  openIdle:
    '이 페이지는 다른 웹사이트가 GladOffice로 보내는 파일을 여는 곳입니다. 지금 파일을 보내는 웹사이트가 없습니다.',
  openHome: 'GladOffice로 이동',
  openWaiting: '{site}에서 보내는 파일을 기다리는 중…',
  openAsk: '{site}에서 GladOffice로 {name} 파일을 열려고 합니다',
  openAskMore:
    '파일은 이 기기에서 열립니다. GladOffice에서 저장하면 편집한 파일이 {site}(으)로 다시 전송됩니다.',
  openOpen: '열기',
  openCancel: '취소',
  openDone: '완료되었습니다. 이 탭을 닫아도 됩니다.',
  openKeep: '편집하는 동안 이 탭을 열어 두세요',
  openKeepMore:
    '{name} 파일이 새 탭에서 열렸습니다. 거기에서 저장하면 이 탭을 통해 {site}(으)로 다시 전송됩니다.',
  openAgain: '다시 열기',
  openDownloadAsk: '{site}에서 {name} 파일을 다운로드하여 GladOffice에서 열까요?',
  openDownloadMore:
    '파일을 다운로드한 사실은 {site}에 알려집니다. 편집한 내용은 다시 전송되지 않습니다.',
  openDownload: '다운로드',
  openLoading: '{site}에서 {name} 다운로드 중…',
  openReady: '{name} 다운로드 완료',
  openKeepHere: '{name} 파일이 새 탭에서 열렸습니다. 이 탭은 닫아도 됩니다.',
  openFailed:
    '{name} 파일을 다운로드할 수 없습니다. 파일이 없어졌거나 {site}에서 다른 웹사이트의 읽기를 허용하지 않을 수 있습니다.',
  openTryAgain: '다시 시도',
  sentGone: '파일이 더 이상 남아 있지 않습니다. 웹사이트에서 다시 여세요.',
  sentSavesBack: '{name} 파일을 저장하면 {site}(으)로 다시 전송됩니다.',
  send_closed:
    '이 파일을 {site}에 연결하는 탭이 닫혀 다시 보낼 수 없습니다. 변경 내용은 이 기기에 보관됩니다.',
  send_refused: '{site}에서 파일을 받지 않았습니다. 변경 내용은 이 기기에 보관됩니다.',
  send_silent: '{site}에서 파일 수신을 확인하지 않았습니다. 변경 내용은 이 기기에 보관됩니다.',
} satisfies Record<keyof typeof en, string>
