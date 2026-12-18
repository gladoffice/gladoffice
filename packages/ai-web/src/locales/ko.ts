// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  helpAbout: '{topic} 정보',
  notReady: '설정은 저장되었습니다. 연결 테스트에 성공할 때까지 AI 도우미는 꺼져 있습니다.',
  byokNote:
    'GladOffice에는 자체 AI 서버나 계정, 크레딧이 없습니다. “이 설정 사용”, “연결 테스트”, “보내기”를 누를 때만 선택한 제공업체에 연결하며, 이용 요금이 부과될 수 있습니다.',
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
  localAgent: '로컬 에이전트(ACP)',
  help_acp:
    '이 컴퓨터에 설치하고 로그인한 코딩 에이전트를 사용합니다. 이용 요금은 해당 에이전트의 구독에 포함됩니다. GladOffice는 “보내기”를 눌렀을 때만 에이전트를 시작합니다.',
  acpAgent: '에이전트',
  acpCustomAgent: '사용자 지정 에이전트',
  acpCommand: '명령어',
  acpTermsNote: '여기에서 에이전트를 사용할 때는 해당 제공업체의 이용 약관이 적용됩니다.',
  acpChecking: '에이전트를 찾는 중…',
  acpFound: '찾음: {path}',
  acpNotFound: '이 컴퓨터에서 에이전트를 찾을 수 없습니다. 설치 방법:',
  acpLogin: '설치한 후 로그인하세요:',
  acpNeedsExtension: 'GladOffice 브라우저 확장 프로그램과 커넥터가 필요합니다.',
  acpConnectorLink: '확장 프로그램과 커넥터 받기',
  acpSetup: '그런 다음 커넥터를 설정하세요:',
  acpNeedsConnector: 'GladOffice 커넥터가 필요합니다. 다음과 같이 설정하세요:',
  copyCommand: '복사',
  commandCopied: '복사됨',
  error_agent: '로컬 에이전트를 선택하세요.',
  acpProblem_noHost:
    '로컬 에이전트를 사용하려면 GladOffice 브라우저 확장 프로그램과 커넥터 또는 데스크톱 앱이 필요합니다. AI 설정을 확인하세요.',
  acpProblem_notFound:
    '이 컴퓨터에서 에이전트의 실행 명령어를 찾을 수 없습니다. AI 설정을 확인하세요.',
  acpProblem_noConnector:
    '커넥터가 설정되지 않아 에이전트가 GladOffice에 연결할 수 없습니다. AI 설정을 확인하세요.',
  acpProblem_start: '에이전트가 시작되지 않았거나 응답하지 않았습니다.',
  acpProblem_login: '에이전트에 로그인해야 합니다. 터미널에서 로그인한 후 다시 시도하세요:',
  acpProblem_exited: '에이전트가 예기치 않게 종료되었습니다. 다시 시도하세요.',
  acpProblem_refused: '에이전트가 요청을 거부했습니다.',
  acpProblem_protocol: '에이전트가 GladOffice에서 읽을 수 없는 답변을 보냈습니다.',
  acpProblem_off:
    '로컬 에이전트 기능이 꺼져 있거나 이 에이전트가 선택되어 있지 않습니다. GladOffice 확장 프로그램 설정에서 이 기능을 켜고 해당 에이전트를 선택하세요.',
  acpProblem_offDesktop:
    '로컬 에이전트 기능이 꺼져 있거나 이 에이전트가 선택되어 있지 않습니다. AI 설정의 “이 컴퓨터의 로컬 에이전트”에서 이 기능을 켜고 해당 에이전트를 선택하세요.',
  acpOff: 'GladOffice 확장 프로그램 설정에서 이 기능을 켜세요.',
  acpOffDesktop: '아래 “이 컴퓨터의 로컬 에이전트”에서 이 기능을 켜세요.',
  acpNoneTicked: 'GladOffice 확장 프로그램 설정에서 에이전트를 선택하세요.',
  acpNoneTickedDesktop: '아래 목록에서 에이전트를 선택하세요.',
  acpOpenSettings: '확장 프로그램 설정 열기',
  acpLocalTitle: '이 컴퓨터의 로컬 에이전트',
  acpSwitch: 'GladOffice에서 로컬 AI 에이전트 사용 허용',
  acpNoticeLead:
    '이 기능을 켜면 GladOffice 페이지가 아래 목록에서 선택한 AI 에이전트를 이 컴퓨터에서 시작할 수 있습니다. 에이전트는 사용자의 계정과 구독을 이용해 문서를 편집합니다.',
  acpNoticeTrust:
    'gladoffice.com을 신뢰해야 합니다. 이 사이트에서 실행되는 코드는 선택한 에이전트를 시작하고 사용자를 대신해 에이전트의 권한 요청에 응답할 수 있습니다.',
  acpNoticeTerms:
    '에이전트를 사용하기 전에 제공업체의 이용 약관에서 타사 앱이 구독을 이런 방식으로 사용할 수 있는지 확인하세요. 일부 제공업체는 이를 금지합니다. 예를 들어 Anthropic의 Claude 구독은 여기에서 사용할 수 없습니다.',
  acpNoticeResponsible:
    '제공업체의 이용 약관을 위반해 계정이 제한되거나 폐쇄되는 등의 결과가 발생하면 그 책임은 사용자 본인에게 있습니다.',
  acpNoticeTurnOff: '필요하지 않을 때는 이 기능을 끄세요.',
  acpUnderstand: '이해했습니다',
  acpAllowed: 'GladOffice에서 시작할 수 있는 에이전트',
  acpSaveFailed: '설정을 저장할 수 없습니다.',
  acpSaved: '저장했습니다.',
  acpSaveCancelled: '저장을 취소했습니다. 변경된 내용이 없습니다.',
  copyPromptProvider: '내 AI 도구에 프롬프트 복사(MCP 경유)',
  help_prompt:
    '여기서는 아무것도 전송하지 않습니다. AI 기능을 실행할 때마다 프롬프트가 복사됩니다. GladOffice의 MCP 서버에 연결해 둔 AI 도구에 프롬프트를 붙여넣으세요. 그러면 해당 도구가 현재 열려 있는 문서를 편집합니다. 연결을 설정하려면 “npx gladoffice setup” 명령을 실행하세요.',
  problem_offline:
    '설정에서 “완전한 오프라인 모드로 작업”이 켜져 있어 아무것도 전송되지 않았습니다. 이 제공업체를 이용하려면 해당 옵션을 끄세요.',
  acpProblem_offline:
    '설정에서 “완전한 오프라인 모드로 작업”이 켜져 있어 로컬 에이전트가 시작되지 않습니다. 에이전트를 사용하려면 해당 옵션을 끄세요.',
  encryptKey: 'Encrypt the API key with a passphrase',
  encryptKeyNote:
    'The key is stored encrypted, and the app asks for the passphrase once per page, before the first request. A forgotten passphrase cannot be recovered: forget the key and enter it again.',
  passphrase: 'Passphrase',
  passphraseConfirm: 'Confirm passphrase',
  passphraseKeep: 'Leave empty to keep the current passphrase',
  error_passphrase: 'Enter the same passphrase in both fields.',
  error_locked: 'The key is still locked. Enter its passphrase to change these settings.',
  unlockTitle: 'Unlock the API key',
  unlockText: 'Enter the passphrase that encrypts your API key in this browser.',
  unlockWrong: 'The passphrase is wrong.',
  unlockButton: 'Unlock',
  unlockCancel: 'Cancel',
} satisfies AiPanelStrings
