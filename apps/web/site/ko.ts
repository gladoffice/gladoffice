// SPDX-License-Identifier: Apache-2.0
import type { SiteStrings } from './en'

export default {
  // shared
  openApp: '{brand} 열기',
  navAbout: '소개',
  navPrivacy: '개인정보 보호',
  navLicenses: '라이선스',
  navStyles: '스타일',
  navHelp: '도움말',
  navDocs: '개발자 문서',
  opensInNewTab: '새 탭에서 열립니다',

  // Not found (404.html)
  notFoundTitle: '페이지를 찾을 수 없습니다',
  notFoundText: '이 주소에는 아무것도 없습니다. 링크가 오래되었거나 잘못 입력되었을 수 있습니다.',

  // About
  aboutTitle: '{brand} 소개',
  aboutDescription:
    '개인정보 보호를 우선하는 오픈 소스 웹·데스크톱 오피스: 문서·스프레드시트·프레젠테이션·PDF·디자인·동영상·이미지·음악 및 악보 등. 가입·추적 없음',
  aboutIntro: '{brand}는 브라우저와 데스크톱에서 사용하는 무료 오픈 소스 오피스 제품군입니다.',
  aboutApps:
    '문서, 스프레드시트, 프레젠테이션, PDF, 디자인, 웹 및 앱 목업, 동영상, 이미지, 벡터 그림, 음악, 오디오, 코드와 텍스트를 다룰 수 있습니다.',
  aboutNoAccount: '계정이 필요 없으며 사용자를 추적하지 않습니다.',
  aboutOffline: '오프라인에서도 작동합니다.',
  aboutLocal: '파일은 사용자 기기에 그대로 남습니다.',
  aboutFormats: 'Word, Excel, PowerPoint, PDF 파일을 열고 저장합니다.',
  aboutAi:
    '원하는 경우 직접 선택한 제공업체의 AI를 사용할 수 있습니다. 텍스트 인식, 배경 제거, 개체 제거, 텍스트 음성 변환은 기기에서 실행됩니다.',
  versionHeading: '버전',
  version: '버전 {version}',
  licensesPointer: '소스 코드, 라이선스 및 사용 허가: {licenses}.',
  footerLicence: '텍스트 {text} · 이미지 {pictures} · 코드 {code}',
  connectorPointer:
    '컴퓨터에서 실행하는 Claude Code나 Codex 같은 AI 도구는 {connector}를 통해 GladOffice에서 작업할 수 있습니다.',
  licenseLink: '라이선스',
  thirdPartyNotices: '타사 고지',
  noticeLink: '고지',
  converterText:
    '선택적으로 사용할 수 있는 변환기는 WebAssembly용으로 빌드된 LibreOffice를 사용해 이전 Office 및 OpenDocument 파일(doc, xls, ppt, odt, ods, odp, rtf)을 열고 저장합니다. LibreOffice는 Mozilla Public License 2.0을 따릅니다. 소스 코드: {libreoffice}. 저희가 수정한 내용과 빌드 스크립트: {buildScripts}.',
  contactHeading: '문의',
  contactText: '질문과 제안은 {email}로 보내 주세요.',
  privacyPointer: 'GladOffice의 데이터 처리 방식: {privacy}.',

  // Licences & credits
  licensesTitle: '라이선스 및 크레딧',
  licensesDescription:
    'GladOffice, 사용된 라이브러리 및 GladOffice로 만든 저작물의 라이선스, 사용 허가와 크레딧입니다.',
  openSourceHeading: '오픈 소스',
  openSourceText:
    'GladOffice는 Apache License 2.0에 따라 공개된 오픈 소스 소프트웨어입니다({license}). 소스 코드는 {github}에서 확인할 수 있습니다. 타사 구성 요소에는 각각의 라이선스가 적용됩니다.',
  ownershipHeading: '파일은 사용자의 소유입니다',
  ownershipText:
    '직접 만든 문서와 기타 저작물은 사용자의 소유입니다. 저희는 이에 대해 어떠한 권리도 주장하지 않습니다.',
  permissionHeading: '사용자가 만든 저작물에 대한 추가 허가',
  permissionText:
    '또한 GladOffice의 템플릿, 이미지, 아이콘, 음악과 사운드를 사용해 만든 문서, 슬라이드, 사이트, 동영상, 음악 및 기타 저작물은 상업적 목적을 포함한 모든 목적으로 사용할 수 있습니다. 출처를 표시하거나 라이선스 고지를 포함할 필요가 없습니다.',
  permissionScope:
    '이 허가는 사용자가 만든 저작물에 관한 것입니다. 글꼴과 타사 구성 요소에는 각각의 라이선스가 계속 적용됩니다.',
  templatesHeading: '템플릿',
  templatesText: 'GladOffice 템플릿은 기여자들이 AI의 도움을 받아 만듭니다.',
  websiteTextHeading: '웹사이트 텍스트와 프롬프트',
  websiteText:
    'GladOffice 웹사이트에만 게시되는 글, 즉 스타일 사이트의 스타일 설명과 도움말 사이트의 글에는 {ccBySa} 라이선스가 적용됩니다. AI 가이드와 앱 내 도움말처럼 앱이나 명령줄 도구에도 포함되는 글에는 코드와 동일하게 Apache 라이선스 2.0이 적용됩니다.',
  promptsText:
    '스타일 사이트와 앱에서 복사할 수 있도록 제공하는 프롬프트는 {cc0}에 따라 퍼블릭 도메인으로 기증됩니다.',
  promptsCheck:
    '프롬프트를 바탕으로 AI가 만든 결과물을 사용하기 전에 다른 사람의 권리를 침해하지 않는지 등을 확인하세요.',
  picturesHeading: '이미지',
  picturesText:
    'GladOffice의 이미지는 기여자들이 AI의 도움을 받아 만들며, CC0 1.0 Universal에 따라 퍼블릭 도메인으로 기증됩니다.',
  illustrationsText:
    'SVG 에셋 라이브러리의 인물 일러스트 중 일부는 CC0 1.0에 따라 퍼블릭 도메인으로 기증된 네 세트에서 가져왔습니다. Pablo Stanley의 Humaaans와 Open Peeps, Kenney의 Toon Characters 1과 Shape Characters입니다. 세트 제작자들에게 감사드립니다. GladOffice에서 사용할 수 있도록 이 일러스트를 개별 파츠로 다시 나누고 애니메이션용 리깅을 적용했습니다. Open Peeps의 인물은 해당 세트의 공식 색상 팔레트로 채색했습니다. 각 일러스트의 출처는 {assets}에 나와 있습니다.',
  iconsHeading: '아이콘',
  iconLibrariesText:
    '아이콘은 타사 아이콘 라이브러리에서 가져왔습니다. Phosphor Icons, Octicons 및 Fluent UI System Icons는 MIT 라이선스, Lucide는 ISC 라이선스로 제공됩니다. 각 라이선스 전문은 {notices}에 있습니다.',
  fontsHeading: '글꼴',
  fontsText:
    'GladOffice에 포함된 모든 글꼴 모음에는 SIL Open Font License(OFL) 또는 Apache 2.0이 적용됩니다. 문서에 포함하는 것이 허용됩니다. 예약된 글꼴 이름(Reserved Font Names)과 로컬 이름 변경 사항은 {notice} 및 {notices}의 글꼴 라이선스에 기록되어 있습니다. OFL 글꼴 파일은 단독으로 판매할 수 없습니다.',
  musicHeading: '음악과 사운드',
  musicIntro:
    'GladOffice의 음악과 사운드는 녹음이 아닌 악보 또는 코드 내 합성 매개변수로 저장됩니다.',
  musicScores:
    '.gladmusic 파일에는 음표, 리듬, 악기 선택 등의 음표 데이터가 담겨 있습니다. 창작곡과 클래식 곡의 악보 파일은 모두 CC0 1.0 Universal을 따릅니다. {scoreLicense}를 참고하세요.',
  musicSources:
    '클래식 악보는 퍼블릭 도메인의 인쇄 악보와 CC0 또는 퍼블릭 도메인의 디지털 인코딩에서 가져왔습니다. OpenScore, PDMX, Mutopia 및 {notice}에 나열된 다른 출처에 감사드립니다.',
  musicSynth:
    '사운드는 GladOffice 신시사이저(Apache-2.0 코드)가 브라우저에서 생성합니다. 악기 소리를 정의하는 신시사이저의 매개변수 파일도 Apache-2.0 소프트웨어의 일부입니다. 매개변수는 CC0 또는 퍼블릭 도메인의 녹음에 맞춰 조정했으며, 해당 녹음은 함께 배포하지 않습니다. 출처는 {notice}와 {assets}에 나와 있습니다.',
  musicEffects:
    '신시사이저는 코드(Apache-2.0)에 정의된 합성 매개변수로 효과음을 생성합니다. 일부 매개변수는 참고 녹음을 분석해 얻었으며, 해당 녹음은 함께 배포하지 않습니다. {assets}의 “Sound effects analysed from recordings” 항목을 참고하세요.',
  musicExports:
    '내보내거나 프레젠테이션에 넣은 음악과 사운드는 사용자의 저작물로, 위의 추가 허가가 적용됩니다. MP3, WAV, FLAC, M4A, PDF/PNG/SVG 악보와 동영상이 모두 포함됩니다.',
  builtOnHeading: '사용된 프로젝트와 소스 코드',
  builtOnIntro: 'GladOffice가 주로 사용하는 타사 엔진과 라이브러리에는 다음이 포함됩니다.',
  builtOnSvelte: 'Svelte(Sheets를 제외한 거의 모든 인터페이스);',
  builtOnText:
    'Mainfunc, Inc.(Genspark)의 GenOffice, Apache-2.0(문서 편집기 및 .docx, .xlsx, .pptx 파일을 읽고 쓰고 변환하는 엔진);',
  builtOnDocs: 'Tiptap 및 ProseMirror(Docs);',
  builtOnSheets: 'Univer, React, IronCalc 및 Calamine(Sheets);',
  builtOnPdf:
    'PDFium, PDF.js, pdf-lib, Tesseract 및 QuickJS(PDF 처리에 사용하며 Tesseract는 이미지의 텍스트도 인식함);',
  builtOnCode: 'CodeMirror, marked, KaTeX 및 Mermaid(Code & Text);',
  builtOnMusic: 'VexFlow 및 tonal(Music);',
  builtOnLayout: 'Pretext, opentype.js, HarfBuzz 및 Mediabunny(레이아웃, 글꼴, 동영상);',
  builtOn3d: 'three.js(3D 모델 및 장면);',
  builtOnPictures:
    'ONNX Runtime, U²-Net(이미지 배경 제거), MI-GAN(개체 및 잡티 제거에 사용하며, 데이터셋 제작자가 학술 연구 및 교육용으로 제공하는 Places2 데이터셋으로 학습됨);',
  builtOnUpscale:
    'Real-ESRGAN(이미지 확대에 사용. 개발진은 DF2K와 OST 이미지 데이터 세트로 모델을 학습시켰으며, DF2K에 포함된 DIV2K는 “학술 연구 목적으로만 제공”됨);',
  builtOnSpeech:
    'Kokoro, CMUdict, jieba 및 pypinyin(오프라인 텍스트 음성 변환; Kokoro 중국어 음성의 학습 데이터는 LongMaoData에서 라이선스를 받음);',
  builtOnSpeechToText: 'Whisper, Silero VAD 및 OpenCC(오프라인 음성 텍스트 변환);',
  enginesText: '각 라이선스와 크레딧은 {notices}에 있으며, 기타 감사의 글은 {notice}에 있습니다.',
  mtxText:
    'MicroType Express(MTX) 디코더는 MPL-2.0을 따릅니다. 소스 코드는 저장소의 {mtx}에 있습니다.',
  trademarksHeading: '고지 사항',
  trademarksText:
    'GladOffice는 독립적인 프로젝트입니다. Microsoft, Adobe, Genspark를 비롯한 어떤 회사나 단체와도 제휴 관계가 없습니다. 언급된 Word, Excel, PowerPoint, PDF 등의 이름은 각 소유자의 상표이며 파일 형식 호환성을 설명하는 용도로만 사용됩니다.',
  sourceStatementText:
    '이 프로젝트는 소스가 공개되지 않은 어떠한 독점 소프트웨어도 디스어셈블하거나 리버스 엔지니어링하지 않았습니다. 사용하는 모든 외부 코드와 라이브러리는 자유 및 오픈 소스 소프트웨어로, 허용적 라이선스(MIT, Apache 2.0, BSD 등) 또는 약한 카피레프트 라이선스(MPL 2.0)를 따릅니다. GPL, AGPL, LGPL 등 강한 카피레프트 라이선스의 코드는 사용하지 않습니다.',
  copyrightHeading: '저작권 관련 문의',
  copyrightText:
    '저작권 관련 우려 사항이 있으면 확인할 수 있도록 해당 항목과 자세한 내용을 {email}로 보내 주세요.',
  scoreLicenseLink: '악보 라이선스(CC0 1.0)',
  assetModificationsLink: '에셋 수정 사항',

  // Connector (connector.html)
  connectorTitle: 'GladOffice 커넥터',
  connectorDescription:
    '컴퓨터의 AI 도구가 GladOffice를 사용할 수 있게 해 주는 작은 프로그램인 GladOffice 커넥터를 설치하세요.',
  connectorIntro:
    'Claude Code, Codex, Cursor 같은 컴퓨터의 AI 도구는 같은 컴퓨터에 있는 작은 프로그램인 GladOffice 커넥터를 통해 GladOffice를 사용합니다. 웹 페이지나 브라우저 확장 프로그램은 이 프로그램의 역할을 할 수 없으므로 브라우저와 별도로 한 번 설치해야 합니다.',
  connectorInstallHeading: '설치',
  connectorNode:
    '커넥터에는 Node.js 22.12 이상이 필요합니다. 터미널에서 운영체제에 맞는 명령을 실행하면 브라우저와 AI 도구의 연결을 한 번에 설정할 수 있습니다.',
  connectorMacLinux: 'macOS 및 Linux',
  connectorWindows: 'Windows(PowerShell)',
  connectorDevelopers: '개발자용(npm)',
  connectorAfter:
    '그런 다음 이미 실행 중이던 AI 도구를 다시 시작해 커넥터를 찾을 수 있게 하고, GladOffice 브라우저 확장 프로그램에서 ‘다시 시도’를 선택하세요.',
  connectorRemoveHeading: '제거',
  connectorRemove: '브라우저와 AI 도구의 연결을 해제하려면 다음 명령을 실행하세요:',
  connectorReleases:
    '설치 스크립트는 GladOffice의 각 릴리스에 포함되어 있습니다({releases}). Node.js를 확인한 다음 위의 설정 명령을 실행합니다.',
  copy: '복사',
  copied: '복사됨',

  // Privacy
  privacyTitle: '개인정보 보호',
  privacyDescription:
    'GladOffice는 사용자에 관한 어떠한 정보도 수집하지 않습니다. 문서는 사용자 기기 밖으로 나가지 않습니다.',
  privacyIntro:
    'GladOffice는 브라우저에서 실행됩니다. 사용자에 관한 어떠한 정보도 수집하지 않으며, 문서는 사용자 기기 밖으로 나가지 않습니다.',
  noneHeading: '사용하지 않는 것',
  noneAnalytics: '어떠한 형태의 분석이나 통계도 없습니다.',
  noneTracking: '광고와 소셜 미디어 플러그인을 통한 추적이 없습니다.',
  noneAccounts: '계정이 없습니다.',
  noneCookies:
    '쿠키나 이와 유사한 데이터를 서버로 보내지 않습니다. GladOffice가 브라우저에 보관하는 정보(언어, 테마, 주석에 사용할 이름 등의 설정과 최근 파일 목록, 복구용 사본)는 앱 작동에만 사용됩니다. 이 정보는 브라우저에만 남고 기기 간에 동기화되지 않으며, 이 사이트의 브라우저 데이터를 지우면 삭제됩니다. 설정에서 설정값을 파일로 내보냈다가 다시 가져올 수 있으며, 원하면 브라우저에 저장된 문서도 포함할 수 있습니다. 파일은 직접 저장한 위치에 남고, AI 제공업체 키는 내보내지 않습니다. 사이트 자체는 정적이며 앱은 브라우저에서 로컬로 실행됩니다.',
  noneFonts:
    '외부 글꼴이 없습니다. 모든 글꼴은 저희 도메인에 호스팅되며 Google Fonts나 다른 글꼴 서비스를 사용하지 않습니다.',
  noneResources:
    '외부 리소스가 없습니다. 템플릿과 기타 파일은 저희 도메인에 호스팅되며, 다른 사이트의 콘텐츠를 직접 불러오거나 삽입하지 않습니다.',
  documentsHeading: '사용자의 문서',
  documentsText:
    '열거나 만들거나 편집하는 문서는 기기 밖으로 나가지 않습니다. 다만 AI 제공업체로 보내는 내용(아래 참조) 외에 두 가지 예외가 있으며, 둘 다 사용자가 직접 시작합니다. 다른 웹사이트가 GladOffice로 파일을 보내고 사용자가 열기에 동의한 경우, 저장하면 편집한 파일이 그 웹사이트로 다시 전송됩니다. 데스크톱 앱의 휴대폰 리모컨은 슬라이드와 발표자 노트를 암호화하지 않은 채 로컬 네트워크를 통해 휴대폰으로 보냅니다. 최근 파일 목록과 저장하지 않은 작업을 보호하는 복구용 사본은 브라우저 저장소(IndexedDB)에 보관됩니다. 오프라인 캐시에는 앱과 GladOffice 자체 사이트에서 내려받은 파일(템플릿, 이미지, 음악, 글꼴과 각 기능을 사용한 뒤 내려받은 변환기, 텍스트 인식 데이터, AI 모델, 음성)만 보관되며, 문서는 보관하지 않습니다.',
  aiHeading: 'AI',
  aiText:
    'AI는 기본적으로 꺼져 있습니다. AI 제공업체를 직접 설정한 뒤에는 보내기를 누르거나 문서 번역, 맞춤법 검사, 이미지 생성 같은 AI 명령을 실행할 때만 콘텐츠가 브라우저에서 해당 제공업체로 직접 전송됩니다. “연결 테스트”나 “이 설정 사용”을 누르면 짧은 테스트 내용이 전송됩니다. GladOffice 서버는 이 과정에 관여하지 않으며 키는 기기에만 남습니다. 텍스트 인식, 음성 인식, 배경 제거, AI 개체 제거, 스마트 확대 및 보정, 스마트 노이즈 제거, 텍스트 음성 변환에는 제공업체가 필요 없습니다. 이 기능들은 처음 사용할 때 자체 사이트에서 내려받은 모델과 데이터로 기기에서 실행되며 처리 대상도 기기 밖으로 나가지 않습니다.',
  externalHeading: '문서의 외부 콘텐츠',
  externalText:
    '문서에 다른 사이트의 이미지 링크가 있어도 이미지를 불러오지 않습니다. GladOffice는 대신 자리 표시자나 링크를 표시하므로 문서를 열기만 해서는 다른 사이트에 접속하지 않습니다. Design, Website & App, Slides에 직접 삽입한 동영상이나 지도 등의 콘텐츠는 미리 보기를 누른 뒤에만 해당 사이트에서 불러옵니다. 내보낸 사이트에서는 평소처럼 불러옵니다. 타임스탬프를 추가해 문서에 서명하면 지정한 타임스탬프 서버에는 서명의 지문만 전송됩니다.',
  publishHeading: 'Publishing a website',
  publishText:
    'When you press Publish, GladOffice sends the website’s files and your access token straight from your device to the service you chose, Cloudflare or GitHub, and to no one else. Nothing is sent before that. Anyone can open the published site, and everyone can see the files of a public repository.',
  publishToken:
    'The token is never part of a document or a settings backup. In the desktop app it is kept in your system’s keychain or, when there is none, only until you close the app. In the web app, which publishes only to GitHub, it is kept in memory until you close or reload the page or, if you choose to remember it, unencrypted in this browser until you clear the site’s data. Forget token removes it at any time.',
  publishKept:
    'The document remembers where the website is: for Cloudflare the account, name and address, for GitHub the repository, branch and folder. The repository also holds the document’s internal id and a list of the website’s files.',
  logsHeading: '서버 로그',
  logsText:
    '이 사이트는 Cloudflare에 호스팅되는 정적 페이지로 구성됩니다. 저희는 자체 서버를 운영하거나 접속 로그를 보관하지 않습니다. Cloudflare는 페이지를 제공하고 공격을 차단하기 위해 {cloudflarePolicy}에 따라 각 방문의 기술 정보(IP 주소, 브라우저 정보, 필요한 경우 보안 쿠키 등)를 처리하며, 이 처리는 저희가 통제하지 않습니다. Cloudflare의 모든 선택적 통계 기능(Web Analytics와 브라우저 성능 분석 등)을 꺼 두었고, 페이지에는 어떠한 분석 스크립트도 없습니다. 대시보드에는 플랫폼에 기본으로 포함된 합계만 표시되며 개별 방문자는 표시되지 않습니다.',
  cloudflarePolicy: '자체 개인정보 처리방침',
  logsOtherSites:
    'gladoffice.com 아래의 다른 사이트(템플릿 사이트 tmpl…, 글꼴 사이트 font…, 이미지 사이트 img…, 스타일 사이트의 그림 thumb… 및 preview…, 데스크톱 앱의 패키지 저장소 apt…)와 문서 변환기 파일도 같은 방식으로 호스팅됩니다.',
  extensionHeading: '브라우저 확장 프로그램과 컴퓨터의 AI 도구',
  extensionText:
    'GladOffice 브라우저 확장 프로그램은 선택 사항입니다. gladoffice.com에서만 실행되며 컴퓨터의 프로그램과 통신하고 확장 프로그램 자체의 설정을 저장하는 데 필요한 권한 2개만 요청합니다. 아무 정보도 수집하지 않으며 인터넷으로 아무것도 보내지 않습니다. GladOffice 페이지와 컴퓨터의 GladOffice 명령줄 도구 사이에서 메시지만 전달합니다. 직접 실행하는 AI 도구는 이 명령줄 도구를 통해 페이지에 열려 있는 문서를 읽고 편집할 수 있습니다. 페이지에서 허용하기 전에는 아무 연결도 이루어지지 않습니다. 도구가 연결된 동안 페이지에 연결 상태가 표시되며 언제든지 연결을 끊을 수 있습니다. 데스크톱 앱도 같은 연결을 허용하지만 사용자의 컴퓨터에서 오는 연결만 받습니다. 이 도구가 AI 제공업체에 무엇을 보내는지는 해당 도구와 제공업체에 달려 있습니다.',
  extensionSees:
    '이러한 도구를 한 번 허용하면 다시 묻지 않고 읽습니다. 여기에는 두 목록도 포함됩니다. GladOffice에서 열린 탭: 각 탭의 이름과 유형, 저장하지 않은 변경 사항이 있는지, 저장할 수 있는 형식, 재생 중인 내용. 최근 파일: 각 파일의 이름, 유형, 크기와 마지막으로 변경한 날짜, 별표 표시 여부, 열려 있는지 여부. 이 목록에는 파일 안의 내용이 전혀 들어 있지 않습니다.',
  extensionOpenCheck:
    '컴퓨터의 프로그램이 전체 경로로 파일을 지정하면, 사용자에게 묻지 않고도 그 파일이 GladOffice에서 열려 있고 저장하지 않은 변경 사항이 있는지 알 수 있습니다. 이를 통해 프로그램이 사용자의 작업을 덮어쓰지 않게 됩니다.',
  extensionLimitedUse:
    'GladOffice Bridge의 정보 사용은 제한적 사용(Limited Use) 요건을 포함하여 Chrome Web Store 사용자 데이터 정책을 준수합니다.',
  desktopHeading: '데스크톱 및 모바일 앱, 명령줄',
  desktopText:
    '데스크톱 앱, 모바일 앱, 명령줄 도구는 아무 정보도 수집하지 않습니다. 앱에서 AI는 위 설명과 같이 작동하지만 요청을 브라우저가 아닌 앱에서 보내며, 저장하기로 선택한 키는 시스템의 보안 저장소에 보관합니다. 데스크톱 앱은 하루에 한 번 정도 릴리스가 게시되는 GitHub에서 새 버전을 확인하며, 버전 번호 외에는 식별 정보를 보내지 않습니다. 업데이트 및 저장 공간에서 확인 전에 알림을 받거나 업데이트를 확인하지 않도록 설정할 수 있습니다. 명령줄 도구는 사용자가 주소를 지정한 이미지와, 명령에 필요할 때 저희 자체 사이트에서 가져오는 템플릿, 음악, 이미지, 텍스트 인식 파일만 내려받습니다. verify-site 명령은 사용자가 지정한 사이트와 GitHub의 릴리스 목록도 읽습니다.',
  changesHeading: '변경 사항',
  changesText: '이 페이지가 변경되면 마지막에 표시된 날짜를 갱신합니다.',
  questionsHeading: '제안과 질문',
  questionsText:
    '제안과 질문은 GitHub({github})의 이슈와 토론 또는 {email}로 보내는 이메일로 남겨 주세요.',
  updated: '마지막 업데이트: {date}',
} satisfies SiteStrings
