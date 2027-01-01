// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: '도구',
  failed: '도구를 열 수 없습니다: {error}',
  copy: '복사',
  copied: '복사됨',
  notCopied: '브라우저에서 복사를 허용하지 않았습니다.',
  files: '파일',
  everyday: '일상 도구',
  'short_merge-pdf': 'PDF 병합',
  'short_compress-pictures': '이미지 압축',
  'short_remove-background': '배경 제거',
  'short_picture-text': '이미지에서 텍스트 추출',
  'short_recording-text': '녹음에서 텍스트 추출',
  tool_calculator: '계산기',
  tool_qr: 'QR 코드',
  tool_zones: '시간대',
  tool_timer: '타이머',
  tool_dates: '날짜',
  tool_units: '단위 변환',
  tool_text: '텍스트',
  about_calculator: '산술, 백분율 및 대출 계산',
  about_qr: 'QR 코드 만들기 또는 읽기',
  about_zones: '같은 순간의 여러 도시 시각',
  about_timer: '카운트다운과 스톱워치',
  about_dates: '달력, 공휴일 및 날짜 간격',
  about_units: '길이, 무게, 온도 등',
  about_text: '개수 세기, 정렬, 정리 및 비교',
  words_convert:
    '파일 변환, 형식 변환, 파일 형식 바꾸기, 포맷 변환, 여러 파일 변환, 파일 한꺼번에 변환',
  words_calculator:
    '산술, 사칙연산, 퍼센트, 백분율, 할인율, 할인 계산, 대출, 이자, 금리, 월 상환액, 주택담보대출',
  words_qr:
    '바코드, 코드 스캔, 코드 읽기, 카메라로 스캔, 사진에서 qr 읽기, 와이파이 qr, wifi qr, 연락처 qr, 명함 qr, vcard',
  words_zones: '세계 시계, 세계 시간, 시차, 시차 계산, 현지 시간, 회의 시간 맞추기, utc, gmt',
  words_timer: '스톱워치, 초시계, 카운트다운, 알람, 주방 타이머, 랩타임, 남은 시간, 시간 재기',
  words_dates:
    '공휴일, 휴일, 달력, 나이, 만 나이, 생일, 날짜 차이, 며칠 남았나, 일수 계산, 영업일, 근무일, 날짜 더하기, 며칠 후',
  words_units:
    '단위 환산, 길이 환산, 무게 환산, 온도 변환, 면적 환산, 부피 환산, 속도 변환, 데이터 용량 변환, 인치, 센티미터, 킬로그램, 화씨, 섭씨, 제곱미터, 리터, 메가바이트',
  words_text:
    '단어 수, 단어 개수 세기, 글자 수, 글자수세기, 문자 수, 문장 비교, 텍스트 비교, 차이 비교, diff, 줄 정렬, 중복 줄 제거, 대소문자 변환, 대문자로, 소문자로',
  'words_merge-pdf': 'pdf 합치기, pdf 결합, pdf 통합, pdf 이어 붙이기, 여러 pdf를 하나로',
  'words_compress-pictures':
    '사진 압축, 사진 용량 줄이기, 이미지 용량 줄이기, 이미지 크기 줄이기, 그림 용량 줄이기, jpg 압축',
  'words_remove-background': '누끼, 누끼 따기, 배경 투명, 배경 지우기, 피사체 오려내기, 인물 누끼',
  'words_picture-text':
    'ocr, 문자 인식, 사진 글자 추출, 사진을 텍스트로, 스캔 문서 글자 인식, 스캔본 텍스트 변환',
  'words_recording-text':
    '음성 파일 텍스트 변환, 녹음 파일 받아쓰기, 녹음 파일 전사, 음성 파일 문자 변환, 회의 녹음 텍스트, mp3 텍스트 변환, wav 텍스트 변환',
} satisfies Record<keyof typeof en, string>
