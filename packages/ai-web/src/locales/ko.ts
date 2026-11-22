// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  settingsSummary: 'AI 제공업체와 로컬 키 설정',
  byokTitle: '내 키 사용하기',
  byokNote:
    'GladOffice에는 AI 서버, 계정, 크레딧이 없습니다. 보내기와 연결 테스트를 누를 때만 선택한 제공업체에 연결되며, 제공업체가 사용 요금을 부과할 수 있습니다.',
  provider: '제공업체',
  customProvider: '사용자 지정(OpenAI 호환)',
  customBaseUrl: '사용자 지정 API 기본 URL',
  hostsLabel: '앱이 연결할 수 있는 다른 호스트 (한 줄에 하나씩)',
  hostsNote: '추가한 호스트는 페이지를 새로고침하면 적용됩니다.',
  hostNotAllowed:
    '이 페이지는 {host}에 연결할 수 없습니다. “앱이 연결할 수 있는 다른 호스트”에 추가한 다음 페이지를 새로고침하세요.',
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
  savedRemembered:
    '이 브라우저에 저장했습니다. 보내기 또는 연결 테스트를 누르기 전에는 아무것도 전송되지 않습니다.',
  savedSession:
    '사용할 수 있습니다. 키는 이 페이지를 닫거나 새로고침할 때까지 유지됩니다. 보내기 또는 연결 테스트를 누르기 전에는 아무것도 전송되지 않습니다.',
  sessionNotStored:
    '이번 세션에서 사용할 수 있습니다. 새 키는 저장되지 않았지만, 이전에 저장한 키가 브라우저 저장소에 남아 있다가 새로고침 후 다시 나타날 수 있습니다. 지우려면 브라우저 설정에서 이 사이트의 데이터를 삭제하세요.',
  saveFailed: '설정을 저장할 수 없습니다.',
  forgotten: '키를 지웠습니다.',
  forgetPartial:
    '이 페이지에서는 키를 사용 중지했지만, 이전에 저장한 키가 브라우저 저장소에 남아 있을 수 있습니다. 지우려면 브라우저 설정에서 이 사이트의 데이터를 삭제하세요.',
  forgetFailed:
    '브라우저 저장소를 지울 수 없습니다. 브라우저 설정에서 이 사이트의 데이터를 삭제하세요.',
  help_anthropic:
    '요청은 api.anthropic.com으로 바로 전송됩니다. 키와 보내는 텍스트는 그곳으로만 전송됩니다.',
  help_openai:
    '요청은 api.openai.com으로 바로 전송됩니다. 키는 이 브라우저에 남으며, 이 사이트의 다른 스크립트와 확장 프로그램이 읽을 수 있으므로 폐기할 수 있는 키를 사용하세요.',
  help_gemini:
    '요청은 generativelanguage.googleapis.com으로 바로 전송됩니다. 키는 주소가 아니라 헤더에 담겨 전송됩니다.',
  help_custom:
    'OpenAI의 채팅 API처럼 작동하는 모든 서비스에 사용할 수 있습니다. 서비스의 기본 URL을 입력하세요. 보통 /v1로 끝납니다. 서비스는 웹 페이지의 요청을 받아야 하며, 그렇지 않으면 연결 테스트에서 알려 줍니다. 암호화되지 않은 http://는 localhost에서만 작동합니다.',
  error_provider: '지원되는 AI 제공업체를 선택하세요.',
  error_key: '내 API 키를 입력하세요.',
  error_model: '제공업체의 모델 ID를 입력하세요.',
  error_modelSpaces: '모델 ID에는 공백을 넣을 수 없습니다.',
  error_baseUrl: '서비스의 기본 URL 전체를 입력하세요. 예: https://api.example.com/v1',
  error_ipv6:
    '로컬 HTTP 엔드포인트에는 http://localhost 또는 http://127.0.0.1을 사용하세요. IPv6 HTTP는 브라우저 보안 정책으로 차단됩니다.',
  error_https: '사용자 지정 엔드포인트는 HTTPS를 사용해야 합니다(localhost에서는 HTTP 가능).',
  error_endpointParts: '엔드포인트에는 자격 증명, 쿼리 매개변수, 프래그먼트를 넣을 수 없습니다.',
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
  editor_music: '음악',
  editor_svg: 'SVG',
  editor_scene3d: '3D',
  rememberDesktop: '시스템 키체인에 내 키 기억하기',
  rememberNoteDesktop:
    '선택 안 함: 메모리에만 보관되며 GladOffice를 닫거나 이 창을 새로고침하면 지워집니다. 선택함: 키를 지울 때까지 시스템 키체인(macOS는 Keychain, Windows는 자격 증명 관리자, Linux는 Secret Service)에 저장됩니다. 공유 키는 절대 사용하지 마세요.',
  storageUnavailableDesktop:
    '시스템 키체인을 사용할 수 없습니다. 키를 메모리에서만 사용할 수 있습니다.',
  savedRememberedDesktop:
    '시스템 키체인에 저장했습니다. 보내기 또는 연결 테스트를 누르기 전에는 아무것도 전송되지 않습니다.',
  sessionNotStoredDesktop:
    '이번 세션에서 사용할 수 있습니다. 새 키는 저장되지 않았지만, 이전에 저장한 키가 시스템 키체인에 남아 있다가 다시 시작한 후 나타날 수 있습니다. 지우려면 키체인 앱에서 GladOffice 항목을 삭제하세요.',
  forgetPartialDesktop:
    '이 창에서는 키를 사용 중지했지만, 이전에 저장한 키가 시스템 키체인에 남아 있을 수 있습니다. 지우려면 키체인 앱에서 GladOffice 항목을 삭제하세요.',
  forgetFailedDesktop:
    '시스템 키체인을 지울 수 없습니다. 키체인 앱에서 GladOffice 항목을 삭제하세요.',
  help_customDesktop:
    'OpenAI의 채팅 API처럼 작동하는 모든 서비스에 사용할 수 있습니다. 서비스의 기본 URL을 입력하세요. 보통 /v1로 끝납니다. 암호화되지 않은 http://는 localhost에서만 작동합니다.',
  instructionsNoteApp:
    'AI가 한 편집기에서 항상 따르는 지침입니다(예: 숫자 형식, 브랜드 규칙). 이 기기의 GladOffice에 저장되며 해당 편집기의 모든 요청과 함께 전송됩니다.',
  instructionsSavedApp: '이 기기에 저장했습니다.',
  rememberMobile: '이 기기에 내 키 기억하기',
  rememberNoteMobile:
    '선택 안 함: 메모리에만 보관되며 GladOffice를 닫으면 지워집니다. 선택함: 키를 지울 때까지 이 기기의 보안 저장소(Android Keystore 또는 iOS Keychain)에 저장됩니다. 공유 키는 절대 사용하지 마세요.',
  storageUnavailableMobile:
    '이 기기의 보안 저장소를 사용할 수 없습니다. 키를 메모리에서만 사용할 수 있습니다.',
  savedRememberedMobile:
    '이 기기의 보안 저장소에 저장했습니다. 보내기 또는 연결 테스트를 누르기 전에는 아무것도 전송되지 않습니다.',
  sessionNotStoredMobile:
    '이번 세션에서 사용할 수 있습니다. 새 키는 저장되지 않았지만, 이전에 저장한 키가 이 기기에 남아 있다가 다시 시작한 후 나타날 수 있습니다. 지우려면 기기 설정에서 GladOffice 저장 공간을 비우세요.',
  forgetPartialMobile:
    '지금은 키를 사용 중지했지만, 이전에 저장한 키가 이 기기에 남아 있을 수 있습니다. 지우려면 기기 설정에서 GladOffice 저장 공간을 비우세요.',
  forgetFailedMobile:
    '이 기기의 보안 저장소를 지울 수 없습니다. 기기 설정에서 GladOffice 저장 공간을 비우세요.',
  help_customMobile:
    'OpenAI의 채팅 API처럼 작동하는 모든 서비스에 사용할 수 있습니다. 서비스의 기본 URL을 입력하세요. 보통 /v1로 끝납니다. 암호화되지 않은 http://는 localhost에서만 작동합니다.',
  // Presets, thinking and Test connection (docs/spec/ai.md, Settings).
  help_deepseek:
    '요청은 api.deepseek.com으로 바로 전송됩니다. 키는 platform.deepseek.com에서 만드세요. deepseek-flash는 이미지를 읽을 수 있어 렌더링된 페이지를 볼 수 있고, deepseek-v4-pro는 텍스트만 읽습니다.',
  help_openrouter:
    '요청은 openrouter.ai로 바로 전송되고, openrouter.ai가 선택한 모델에 전달합니다. 키는 openrouter.ai에서 만드세요. 연결 테스트를 누르면 모델 ID 목록이 표시됩니다.',
  thinkingMode: '생각',
  thinkingAuto: '자동(편집기별)',
  thinkingOn: '항상 켜짐',
  thinkingOff: '항상 꺼짐',
  thinkingModeNote:
    '생각하면 더 느리지만 실수가 줄어듭니다. 자동으로 두면 정확성이 중요한 문서, 스프레드시트, PDF, 코드에서는 모델이 생각하고, 디자인, 웹사이트, 앱, 프레젠테이션, 음악에서는 더 빠르게 답합니다.',
  pictures: '이 모델은 이미지를 읽을 수 있음',
  picturesNote:
    '모델이 이미지(렌더링된 페이지, 첨부한 이미지, 주석)를 받을 수 있으면 켜세요. 제공업체가 알려 주면 연결 테스트가 자동으로 켭니다.',
  modelReadsPictures: '이미지 읽기 가능',
  modelTextOnly: '텍스트 전용',
  testConnection: '연결 테스트',
  testing: '연결을 테스트하는 중…',
  testOk: '연결되었습니다. 키가 작동하며 “{model}” 모델이 사용 가능합니다.',
  testPictures: '이미지를 읽을 수 있어 렌더링된 페이지를 볼 수 있습니다.',
  testNoPictures: '이미지를 읽을 수 없어 렌더링된 페이지를 볼 수 없습니다.',
  testModelMissing:
    '연결되었고 키도 작동하지만, 이 제공업체의 목록에 “{model}” 모델이 없습니다. 제공업체의 모델 ID 중에서 선택하세요.',
  // What went wrong with a provider request (docs/spec/ai.md, Provider problems).
  problem_key:
    '제공업체가 API 키를 거부했습니다. 키 전체를 복사했는지, 키가 아직 유효한지 확인하세요.',
  problem_rateLimit:
    '제공업체의 요청 한도 또는 할당량에 도달했습니다. 잠시 기다리거나 제공업체에서 요금제와 잔액을 확인하세요.',
  problem_notFound:
    '이 주소에서 아무것도 찾지 못했습니다. 기본 URL을 확인하세요. 보통 /v1로 끝나며 /chat/completions는 붙이지 않습니다.',
  problem_model: '제공업체가 이 모델 ID를 알지 못합니다. AI 설정에서 모델 ID를 확인하세요.',
  problem_tooLarge:
    '요청이 모델에 비해 너무 큽니다. 새 대화를 시작하거나 첨부 파일 수를 줄이거나 더 작은 파일을 첨부하세요.',
  problem_badRequest:
    '제공업체가 요청을 거부했습니다. AI 설정에서 모델 ID를 확인하세요. 일부 모델은 이미지나 도구를 받지 않습니다.',
  problem_server: '제공업체 쪽에 문제가 생겼습니다. 잠시 후 다시 시도하세요.',
  problem_unreachable:
    '제공업체에 연결할 수 없습니다. 연결 상태와 주소를 확인하세요. 일부 서비스는 웹 페이지의 요청을 받지 않습니다.',
  problem_unreachableDesktop:
    '제공업체에 연결할 수 없습니다. 연결 상태와 AI 설정의 주소를 확인하세요.',
  problem_connectionLost: '답변이 끝나기 전에 제공업체와의 연결이 끊어졌습니다. 다시 시도하세요.',
  problem_invalidResponse:
    '제공업체가 GladOffice에서 읽을 수 없는 답변을 보냈습니다. 다시 시도하고, 계속 발생하면 다른 모델을 사용해 보세요.',
  localAgent: 'Local agent (ACP)',
  help_acp:
    'Runs on a coding agent you installed and logged in to on this computer; its own subscription pays. GladOffice starts it only when you press Send.',
  acpAgent: 'Agent',
  acpCustomAgent: 'Custom agent',
  acpCommand: 'Command',
  acpTermsNote: 'The agent vendor’s own terms apply to using it here.',
  acpChecking: 'Looking for the agent…',
  acpFound: 'Found: {path}',
  acpNotFound: 'Not found on this computer. Install it:',
  acpLogin: 'Then log in:',
  acpNeedsExtension: 'Needs the GladOffice browser extension and connector.',
  acpConnectorLink: 'Get the extension and connector',
  acpSetup: 'Then set up the connector:',
  acpNeedsConnector: 'Needs the GladOffice connector. Set it up:',
  copyCommand: 'Copy',
  commandCopied: 'Copied',
  error_agent: 'Choose a local agent.',
  acpProblem_noHost:
    'Local agents need the GladOffice browser extension and connector, or the desktop app. See AI settings.',
  acpProblem_notFound: 'The agent’s command was not found on this computer. See AI settings.',
  acpProblem_noConnector:
    'The agent cannot reach GladOffice: the connector is not set up. See AI settings.',
  acpProblem_start: 'The agent did not start or did not answer.',
  acpProblem_login: 'The agent needs a login. Log in in a terminal, then try again:',
  acpProblem_exited: 'The agent stopped unexpectedly. Try again.',
  acpProblem_refused: 'The agent refused the request.',
  acpProblem_protocol: 'The agent sent an answer GladOffice could not read.',
  acpProblem_off:
    'Local agents are off, or this agent is not ticked. Turn it on in the GladOffice extension settings.',
  acpProblem_offDesktop:
    'Local agents are off, or this agent is not ticked. Turn it on in AI settings, under Local agents on this computer.',
  acpOff: 'Turn this on in the GladOffice extension settings.',
  acpOffDesktop: 'Turn this on below, under Local agents on this computer.',
  acpNoneTicked: 'Tick an agent in the GladOffice extension settings.',
  acpNoneTickedDesktop: 'Tick an agent below.',
  acpOpenSettings: 'Open extension settings',
  acpLocalTitle: 'Local agents on this computer',
  acpSwitch: 'Let GladOffice use local AI agents',
  acpNoticeLead:
    'When this is on, GladOffice pages can start the AI agents you tick below on this computer, and those agents use your account and subscription to edit your documents.',
  acpNoticeTrust:
    'You must trust gladoffice.com: code running on that site can start the agents you tick and answer their permission requests for you.',
  acpNoticeTerms:
    'Before using an agent, check that its provider’s terms allow your subscription to be used this way (by a third-party app). Some forbid it — for example Anthropic’s Claude subscriptions cannot be used here.',
  acpNoticeResponsible:
    'You are responsible for the consequences of breaking a provider’s terms (for example a limited or closed account).',
  acpNoticeTurnOff: 'Turn this off when you don’t need it.',
  acpUnderstand: 'I understand',
  acpAllowed: 'Agents GladOffice may start',
  acpSaveFailed: 'The setting could not be saved.',
} satisfies AiPanelStrings
