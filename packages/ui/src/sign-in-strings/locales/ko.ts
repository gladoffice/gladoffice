// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  signInWith: '{service}로 로그인',
  useToken: '대신 액세스 토큰 사용',
  signedInAs: '{name}(으)로 로그인됨',
  signedIn: '로그인됨',
  signOut: '로그아웃',
  enterCode: 'GitHub에 이 코드를 입력하세요:',
  copy: '복사',
  copied: '복사됨',
  openService: '{service} 열기',
  waiting: '{service}의 응답을 기다리는 중…',
  cancel: '취소',
  goBack: 'GladOffice로 돌아가세요. 이 페이지는 닫아도 됩니다.',
  session: '시스템 키체인을 사용할 수 없어 로그인은 GladOffice를 닫을 때까지만 유지됩니다.',
  failedDenied: '로그인이 거부되었습니다.',
  failedExpired: '로그인 시간이 초과되었습니다. 다시 시도하세요.',
  failedPort:
    '이 컴퓨터의 다른 프로그램이 로그인을 차단하고 있습니다. 해당 프로그램을 종료하거나 액세스 토큰을 사용하세요.',
  failedOffline: '{service}에 연결할 수 없습니다. 연결을 확인하세요.',
  failedBusy: '{service}가 혼잡합니다. 나중에 다시 시도하세요.',
  failed: '로그인 실패: {error}',
  signedOut: '로그인이 만료되었습니다. 다시 로그인하세요.',
  repository: '리포지토리',
  chooseRepository: '리포지토리 선택',
  loading: '불러오는 중…',
  createRepository: '리포지토리 만들기',
  allowRepository: 'GladOffice에 리포지토리 사용 허용',
  noRepository:
    'GladOffice에서 아직 사용할 수 있는 리포지토리가 없습니다. GitHub에서 하나를 선택하거나 먼저 만드세요.',
  repositoryRefused:
    'GladOffice에 이 리포지토리에 쓸 권한이 없습니다. “GladOffice에 리포지토리 사용 허용”에서 선택하세요.',
  account: '계정',
  chooseAccount: '계정 선택',
  accountRefused:
    'Cloudflare에서 허용하지 않았습니다. 로그아웃한 다음 올바른 계정으로 로그인하세요.',
  tokenPage: 'GitHub에서 토큰 페이지 열기',
  tokenRepository: '해당 페이지에서 리포지토리를 선택하고 토큰을 만드세요.',
  tokenPaste: '여기에 토큰을 붙여넣으세요.',
  importSteps: '해당 페이지에서 GitHub와 {repository}를 선택한 다음 Save and Deploy를 누르세요.',
} satisfies Record<keyof typeof en, string>
