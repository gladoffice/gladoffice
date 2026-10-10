// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelPdfPresetStrings } from '../agent-panel-pdf-preset-strings'

export default {
  'pdf.summarize': {
    label: '요약',
    prompt:
      '캡처한 선택 영역을 요약하세요. 선택 영역을 캡처하지 않았다면 PDF를 요약하세요. 범위가 허용하는 경우에만 추가 페이지를 읽으세요. PDF는 변경하지 마세요.',
  },
  'pdf.key-points': {
    label: '핵심 요점',
    prompt:
      '캡처한 선택 영역의 핵심 요점을 나열하세요. 선택 영역을 캡처하지 않았다면 PDF의 핵심 요점을 나열하세요. PDF는 변경하지 마세요.',
  },
  'pdf.review-summary': {
    label: '검토 요약',
    prompt:
      '캡처한 선택 영역의 문제, 질문, 후속 조치를 요약하세요. 선택 영역이 없다면 PDF와 검토 주석을 읽으세요. PDF는 변경하지 마세요.',
  },
  'pdf.process-notes': {
    label: '주석 처리',
    prompt:
      '현재 범위 내에서 PDF의 검토 주석을 읽고 다음 조치를 제안하세요. 사용자가 요청하지 않은 문서 변경을 적용하기 전에 확인을 요청하세요.',
  },
  'pdf.fill-form': {
    label: '양식 작성',
    prompt:
      '편집 가능한 양식 필드를 살펴보세요. 누락된 답변은 질문하고, 개인 정보를 절대 지어내지 마세요. 사용자가 명시적으로 제공한 값만 입력하세요. 서명, 저장, 내보내기는 절대 하지 마세요.',
  },
  'pdf.explain': {
    label: '선택 영역 설명',
    prompt: '캡처한 선택 텍스트만 설명하세요. PDF는 변경하지 마세요.',
  },
  'pdf.translate': {
    label: '선택 영역 번역',
    prompt:
      '캡처한 선택 텍스트만 사용자가 요청한 언어로 번역하세요. 대상 언어가 지정되지 않았다면 질문하세요. 번역을 대화에 표시하고, 사용자가 명시적으로 텍스트 교체를 요청하지 않는 한 PDF는 변경하지 마세요.',
  },
  'pdf.rewrite': {
    label: '선택 영역 다시 쓰기',
    prompt:
      '사실을 지어내거나 의미를 바꾸지 않고 캡처한 선택 텍스트를 더 명확하게 다듬으세요. 선택 영역 교체 도구를 사용하여 캡처한 해당 선택 영역 안에서만 다시 쓴 내용을 적용하세요. 절대 저장하거나 내보내지 마세요.',
  },
  'pdf.redact': {
    label: '선택 영역 가림 처리',
    prompt:
      '선택 영역 가림 처리 도구를 사용하여 캡처한 선택 텍스트에만 내용을 실제로 제거하는 가림 처리를 적용하세요. 다른 내용은 가림 처리하지 마세요. 절대 저장하거나 내보내지 마세요. 이 작업이 최신 편집인 동안에만 실행 취소할 수 있다고 알리세요.',
  },
} satisfies AgentPanelPdfPresetStrings
