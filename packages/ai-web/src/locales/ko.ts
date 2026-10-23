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
  storageUnavailable:
    '브라우저 저장소를 사용할 수 없습니다. 허용되는 경우 키를 메모리에서만 사용할 수 있습니다.',
  savedRemembered: '이 브라우저에 저장했습니다. 네트워크 요청은 없었습니다.',
  savedSession: '이번 세션에서 사용할 수 있습니다. 네트워크 요청은 없었습니다.',
  sessionNotStored:
    '이번 세션에서 사용할 수 있습니다. 새 키는 저장되지 않았지만, 이전에 저장한 키가 브라우저 저장소에 남아 있다가 새로고침 후 다시 나타날 수 있습니다. 지우려면 브라우저 설정에서 이 사이트의 데이터를 삭제하세요.',
  saveFailed: '설정을 저장할 수 없습니다.',
  forgotten: '키를 지웠습니다.',
  forgetPartial:
    '이 페이지에서는 키를 사용 중지했지만, 이전에 저장한 키가 브라우저 저장소에 남아 있을 수 있습니다. 지우려면 브라우저 설정에서 이 사이트의 데이터를 삭제하세요.',
  forgetFailed:
    '브라우저 저장소를 지울 수 없습니다. 브라우저 설정에서 이 사이트의 데이터를 삭제하세요.',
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
  decisionsTitle: '판단',
  decisionsNote:
    '일부 단계는 글을 쓰는 대신 적합한 레이아웃을 고르는 등의 판단을 합니다. 기본적으로 채팅 모델이 처리하며, OpenRouter를 통해 판단 모델인 Jev를 선택할 수도 있습니다.',
  decisionsChatModel: '채팅 모델 사용',
  decisionsJev: 'OpenRouter를 통해 Jev 사용',
  openRouterKey: 'OpenRouter API 키',
  help_jev:
    '판단이 필요한 단계에서만 이 키로 openrouter.ai에 요청을 보냅니다. 키 저장은 위의 키 기억하기 설정을 따릅니다.',
  error_decisionsKey: 'Jev에 사용할 OpenRouter API 키를 입력하세요.',
  instructionsTitle: '지침',
  instructionsNote:
    'AI가 한 편집기에서 항상 따르는 지침입니다(예: 숫자 형식, 브랜드 규칙). 이 브라우저에 저장되며 해당 편집기의 모든 요청과 함께 전송됩니다.',
  instructionsEditor: '편집기',
  instructionsText: '이 편집기의 지침',
  instructionsPlaceholder: '예: 날짜는 ISO 형식으로, 소수점은 두 자리까지 사용하세요.',
  saveInstructions: '지침 저장',
  instructionsSaved: '이 브라우저에 저장했습니다.',
  instructionsFailed: '지침을 저장하지 못했습니다.',
  editor_docs: '문서',
  editor_sheets: '스프레드시트',
  editor_slides: '프레젠테이션',
  editor_pdf: 'PDF',
  editor_design: '디자인, 웹사이트, 앱',
  editor_code: '코드 및 텍스트',
  editor_music: 'Music',
  error_decisionsKeyRejected:
    'OpenRouter가 Jev 판단용 키를 거부했습니다. AI 설정에서 키를 확인하세요.',
  rememberDesktop: '시스템 키체인에 내 키 기억하기',
  rememberNoteDesktop:
    '선택 안 함: 메모리에만 보관되며 GladOffice를 닫거나 이 창을 새로고침하면 지워집니다. 선택함: 키를 지울 때까지 시스템 키체인(macOS는 Keychain, Windows는 자격 증명 관리자, Linux는 Secret Service)에 저장됩니다. 공유 키는 절대 사용하지 마세요.',
  storageUnavailableDesktop:
    '시스템 키체인을 사용할 수 없습니다. 키를 메모리에서만 사용할 수 있습니다.',
  savedRememberedDesktop: '시스템 키체인에 저장했습니다. 네트워크 요청은 없었습니다.',
  sessionNotStoredDesktop:
    '이번 세션에서 사용할 수 있습니다. 새 키는 저장되지 않았지만, 이전에 저장한 키가 시스템 키체인에 남아 있다가 다시 시작한 후 나타날 수 있습니다. 지우려면 키체인 앱에서 GladOffice 항목을 삭제하세요.',
  forgetPartialDesktop:
    '이 창에서는 키를 사용 중지했지만, 이전에 저장한 키가 시스템 키체인에 남아 있을 수 있습니다. 지우려면 키체인 앱에서 GladOffice 항목을 삭제하세요.',
  forgetFailedDesktop:
    '시스템 키체인을 지울 수 없습니다. 키체인 앱에서 GladOffice 항목을 삭제하세요.',
  help_customDesktop:
    '신뢰할 수 있는 엔드포인트를 사용하세요. POST /chat/completions를 지원해야 합니다. 데스크톱 앱이 요청을 직접 보내므로 CORS는 적용되지 않습니다. HTTP는 localhost 또는 127.0.0.1에서만 허용됩니다.',
  decisionsNoteDesktop:
    '일부 단계는 글을 쓰는 대신 적합한 레이아웃을 고르는 등의 판단을 합니다. 기본적으로 채팅 모델이 처리하며, OpenRouter 또는 TypeSafe를 통해 판단 모델인 Jev를 선택할 수도 있습니다.',
  decisionsJevTypeSafe: 'TypeSafe를 통해 Jev 사용',
  typeSafeKey: 'TypeSafe API 키',
  help_jevTypeSafe:
    '판단이 필요한 단계에서만 이 키로 api.typesafe.ai에 요청을 보냅니다. 키 저장은 위의 키 기억하기 설정을 따릅니다.',
  error_decisionsKeyTypeSafe: 'Jev에 사용할 TypeSafe API 키를 입력하세요.',
  error_decisionsKeyRejectedTypeSafe:
    'TypeSafe가 Jev 판단용 키를 거부했습니다. AI 설정에서 키를 확인하세요.',
  instructionsNoteApp:
    'AI가 한 편집기에서 항상 따르는 지침입니다(예: 숫자 형식, 브랜드 규칙). 이 기기의 GladOffice에 저장되며 해당 편집기의 모든 요청과 함께 전송됩니다.',
  instructionsSavedApp: '이 기기에 저장했습니다.',
  rememberMobile: '이 기기에 내 키 기억하기',
  rememberNoteMobile:
    '선택 안 함: 메모리에만 보관되며 GladOffice를 닫으면 지워집니다. 선택함: 키를 지울 때까지 이 기기의 보안 저장소(Android Keystore 또는 iOS Keychain)에 저장됩니다. 공유 키는 절대 사용하지 마세요.',
  storageUnavailableMobile:
    '이 기기의 보안 저장소를 사용할 수 없습니다. 키를 메모리에서만 사용할 수 있습니다.',
  savedRememberedMobile: '이 기기의 보안 저장소에 저장했습니다. 네트워크 요청은 없었습니다.',
  sessionNotStoredMobile:
    '이번 세션에서 사용할 수 있습니다. 새 키는 저장되지 않았지만, 이전에 저장한 키가 이 기기에 남아 있다가 다시 시작한 후 나타날 수 있습니다. 지우려면 기기 설정에서 GladOffice 저장 공간을 비우세요.',
  forgetPartialMobile:
    '지금은 키를 사용 중지했지만, 이전에 저장한 키가 이 기기에 남아 있을 수 있습니다. 지우려면 기기 설정에서 GladOffice 저장 공간을 비우세요.',
  forgetFailedMobile:
    '이 기기의 보안 저장소를 지울 수 없습니다. 기기 설정에서 GladOffice 저장 공간을 비우세요.',
  help_customMobile:
    '신뢰할 수 있는 엔드포인트를 사용하세요. POST /chat/completions를 지원해야 합니다. 앱이 요청을 직접 보내므로 CORS는 적용되지 않습니다. HTTP는 localhost 또는 127.0.0.1에서만 허용됩니다.',
} satisfies AiPanelStrings
