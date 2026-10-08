// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  settingsSummary: 'AI 제공업체와 로컬 키 설정',
  byokTitle: '내 키 사용하기',
  byokNote:
    'GladOffice에는 AI 서버, 계정, 크레딧이 없습니다. 보내기를 클릭할 때만 선택한 제공업체에 연결되며, 해당 API 요금이 발생할 수 있습니다.',
  provider: '제공업체',
  customProvider: '사용자 지정(OpenAI 호환)',
  customBaseUrl: '사용자 지정 API 기본 URL',
  modelId: '모델 ID',
  modelPlaceholder: '제공업체의 모델 ID를 입력하세요',
  apiKey: 'API 키',
  remember: '이 브라우저에 내 키 기억하기',
  rememberNote:
    '선택 안 함: 메모리에만 보관되며 페이지를 닫거나 새로고침하면 지워집니다. 선택함: 키를 지우거나 사이트 데이터를 삭제할 때까지 이 브라우저 프로필에 암호화되지 않은 채 저장됩니다. 이 출처의 스크립트와 브라우저 확장 프로그램이 접근할 수 있습니다. 공유 키는 절대 사용하지 마세요.',
  useSettings: '이 설정 사용',
  forgetKey: '키 지우기',
  askTitle: 'AI에게 묻기',
  askNote:
    '답변은 제안일 뿐입니다. 사용하기 전에 확인하세요. 이 패널은 문서를 자동으로 편집하지 않습니다.',
  conversation: 'AI 대화',
  yourMessage: '메시지',
  promptPlaceholder: '요청을 쓰거나 도움이 필요한 텍스트를 붙여 넣으세요',
  includeContext: '이 요청에 현재 문서의 텍스트 포함',
  send: '제공업체로 보내기',
  stop: '중지',
  storageUnavailable:
    '브라우저 저장소를 사용할 수 없습니다. 허용되는 경우 키를 메모리에서만 사용할 수 있습니다.',
  savedRemembered: '이 브라우저에 저장했습니다. 네트워크 요청은 없었습니다.',
  savedSession: '이번 세션에서 사용할 수 있습니다. 네트워크 요청은 없었습니다.',
  sessionNotStored:
    '이번 세션에서 사용할 수 있습니다. 새 키는 저장되지 않았지만, 이전에 저장한 키가 브라우저 저장소에 남아 있다가 새로고침 후 다시 나타날 수 있습니다. 지우려면 브라우저 설정에서 이 사이트의 데이터를 삭제하세요.',
  saveFailed: '설정을 저장할 수 없습니다.',
  forgotten: '키와 이 대화를 지웠습니다.',
  forgetPartial:
    '이 페이지에서는 키를 사용 중지했지만, 이전에 저장한 키가 브라우저 저장소에 남아 있을 수 있습니다. 지우려면 브라우저 설정에서 이 사이트의 데이터를 삭제하세요.',
  forgetFailed:
    '브라우저 저장소를 지울 수 없습니다. 브라우저 설정에서 이 사이트의 데이터를 삭제하세요.',
  chooseProviderFirst: '먼저 위에서 제공업체를 고르고 키 설정을 적용하세요.',
  waitingFor: '{provider} 응답을 기다리는 중…',
  you: '나',
  ai: 'AI',
  noText: '반환된 텍스트가 없습니다.',
  maxTokens: '제공업체가 출력 토큰 한도에서 멈췄습니다.',
  requestFailed: 'AI 요청에 실패했습니다.',
  help_anthropic:
    '직접 요청에는 Anthropic이 요구하는 direct-browser-access 헤더가 포함됩니다. 키와 선택한 텍스트는 api.anthropic.com으로만 전송됩니다.',
  help_openai:
    '직접 요청은 api.openai.com으로 전송됩니다. OpenAI는 키를 서버 측에 두도록 권장합니다. 브라우저에서 개인 키를 쓰면 스크립트와 확장 프로그램에 키가 노출될 수 있습니다. CORS 지원은 엔드포인트나 계정에 따라 다를 수 있습니다.',
  help_gemini:
    '직접 요청은 generativelanguage.googleapis.com으로 전송되며, 키는 URL이 아닌 헤더에 담깁니다. Google은 운영용 키를 서버 측에 두도록 권장합니다.',
  help_custom:
    '신뢰할 수 있는 엔드포인트를 사용하세요. POST /chat/completions와, 이 출처·Content-Type·Authorization을 허용하는 OPTIONS 사전 요청을 지원해야 합니다. GladOffice는 CORS를 우회할 수 없습니다. HTTP는 localhost 또는 127.0.0.1에서만 허용되며 브라우저의 로컬 네트워크 권한을 따릅니다.',
  error_provider: '지원되는 AI 제공업체를 선택하세요.',
  error_key: '내 API 키를 입력하세요.',
  error_model: '제공업체의 모델 ID를 입력하세요.',
  error_modelSpaces: '모델 ID에는 공백을 넣을 수 없습니다.',
  error_baseUrl: '사용자 지정 API 기본 URL 전체를 입력하세요.',
  error_ipv6:
    '로컬 HTTP 엔드포인트에는 http://localhost 또는 http://127.0.0.1을 사용하세요. IPv6 HTTP는 브라우저 보안 정책으로 차단됩니다.',
  error_https: '사용자 지정 엔드포인트는 HTTPS를 사용해야 합니다(localhost에서는 HTTP 가능).',
  error_endpointParts: '엔드포인트에는 자격 증명, 쿼리 매개변수, 프래그먼트를 넣을 수 없습니다.',
} satisfies AiPanelStrings
