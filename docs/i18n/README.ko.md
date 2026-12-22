<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice

문서, 스프레드시트, 프레젠테이션, PDF, Markdown, HTML을 위한 로컬 작업 우선 브라우저 오피스 제품군입니다. 홈페이지에서 바로 작업 환경이 열립니다. 계정, 애플리케이션 서버, 광고, 분석 도구가 필요하지 않습니다. AI는 선택 사항이며, 사용자가 제공한 키로 선택한 공급자에 직접 연결합니다.

Mainfunc, Inc.의 GenOffice를 기반으로 하며 Apache-2.0 라이선스를 따릅니다. 원본 이력은 `upstream` 원격 저장소를 통해 보존됩니다. 정확한 기준 버전은 UPSTREAM.md를 참고하세요.

## 개발 환경 설정하기

빠르게 클론하려면 `git clone --filter=blob:none https://github.com/gladoffice/gladoffice`를 사용합니다. 이전 커밋의 파일은 어떤 명령이 필요로 할 때만 가져옵니다.

클론한 후와 pull할 때마다 저장소 루트에서 두 명령을 모두 실행하세요.

    bun install            # dependencies
    bun run assets:fetch   # template pictures and hosted fonts

템플릿 이미지와 호스팅 글꼴은 Git에 포함되어 있지 않습니다(packs.json이 [gladoffice/assets](https://github.com/gladoffice/assets) 저장소의 `assets-*` 릴리스에 있는 팩에 고정합니다). 그래서 `bun install`만 실행하면 이들이 없는 상태로 남고 빌드가 오류와 함께 중단됩니다. 처음 가져올 때 약 8.5 GB를 다운로드하며, 같은 컴퓨터의 다른 클론과 worktree는 다운로드한 팩을 재사용합니다. 그런 다음 `bun run dev`로 개발 서버를 시작합니다.

## Ubuntu에서 빌드하기

Node 22.12+(24 권장), Bun 1.4+, Rust 안정 버전, wasm32 타깃, wasm-bindgen-cli 0.2.114를 사용하세요.

    bun install --frozen-lockfile --ignore-scripts
    rustup target add wasm32-unknown-unknown
    cargo install wasm-bindgen-cli --version 0.2.114 --locked
    NODE_OPTIONS=--max-old-space-size=4096 bun run build

정적 사이트는 `dist/`에 생성됩니다. HTTP 서버로 제공해야 합니다. index.html을 파일로 열면 필요한 모듈 및 service worker API를 사용할 수 없습니다. 운영 환경에는 HTTPS가 필요합니다. 캐시, MIME, 헤더 설정은 apps/web/STATIC-HOSTING.md를 참고하세요. 이 프로젝트 작업에서는 웹사이트를 배포하지 않았습니다.

## 파일과 개인정보 보호

로컬 파일을 열거나 제품군으로 끌어다 놓으세요. 지원되는 브라우저에서는 File System Access API를 사용하며, Firefox/Safari에서는 파일 선택과 명시적 다운로드로 대체합니다. 최근 문서, 설정, 복구 스냅샷은 브라우저 로컬 IndexedDB에 저장됩니다. 브라우저 저장소는 삭제되거나 용량 제한을 받을 수 있으므로 중요한 문서는 다운로드한 사본을 보관하세요. 오프라인으로 사용하려면 필요한 리소스를 미리 불러와 캐시해야 합니다. 편집기를 처음 열 때는 해당 리소스가 필요합니다.

AI 키는 기본적으로 메모리에만 저장되며, 명시적으로 선택하면 로컬에 기억할 수 있습니다. 키는 GladOffice 서버로 전송되지 않습니다. 선택한 공급자는 사용자가 제출한 내용을 받으며 API 사용료를 청구할 수 있습니다. 브라우저 또는 공급자의 CORS 정책으로 일부 사용자 지정 엔드포인트를 사용하지 못할 수 있습니다. 신뢰할 수 없는 호스트에 키를 노출하지 마세요.

## 검증 및 제한 사항

현재 포팅이 진행 중이며, 브라우저에서의 완전한 기능 동등성을 보장하지 않습니다. 측정 결과와 명시적으로 지원하지 않는 네이티브 기능은 docs/perf.md, packages/platform/VERIFY.md, apps/web/README.md 및 각 편집기의 웹 README를 참고하세요. 최종 인계 보고서는 통과, 실패, 미실행 검사를 구분합니다. 비교를 위해 기존 네이티브 소스와 테스트가 강제 적용되는 브라우저 빌드 의존성 그래프 밖에 남아 있을 수 있습니다. Electron, 네이티브 CLI, 업데이트 서비스, 엔터프라이즈 코드는 웹 의존성이 아닙니다.

    bun run check:web
    bun run test:e2e:web

테스트 컴퓨터에는 Playwright가 지원하는 브라우저와 Linux 시스템 의존성을 설치해야 합니다. 세 브라우저 테스트 스위트를 실행하기 전에 `bunx playwright install --with-deps chromium firefox webkit`를 실행하세요. 브라우저가 없다는 이유로 테스트를 통과한 것으로 처리하지 마세요.

## 라이선스

업스트림에서 파생된 소스를 포함한 GladOffice의 코드는 Apache-2.0(LICENSE) 라이선스를 따르며, 수정된 업스트림 파일에는 표시가 있습니다. 템플릿(`packages/templates`)은 MIT, 이미지와 음악 라이브러리의 악보는 CC0-1.0, 웹사이트에만 게시되는 텍스트는 CC BY-SA 4.0, 복사할 수 있도록 제공되는 프롬프트는 CC0-1.0 라이선스를 따릅니다. 타사 글꼴, 라이브러리, 포함된 타사 코드는 각각의 저작권과 라이선스를 유지합니다. 정적 배포물에는 NOTICE.md와 생성된 타사 고지가 함께 제공됩니다. 엔터프라이즈 `ee/` 디렉터리는 제거되었습니다. 원래 프로젝트 이름이 등장하더라도 법적 저작자 표시와 정확한 업스트림 출처는 보존됩니다.
