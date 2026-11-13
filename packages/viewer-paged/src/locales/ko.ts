// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  document: '문서 페이지',
  pageLabel: '{page}페이지',
  previousPage: '이전 페이지',
  nextPage: '다음 페이지',
  pageNumber: '페이지 번호',
  pageCount: '/ {count}',
  zoomOut: '축소',
  zoomIn: '확대',
  fitWidth: '너비에 맞추기',
  pageFailed: '이 페이지를 그릴 수 없습니다',
  notPaged: '이 파일은 읽을 수 있는 DjVu 또는 XPS 문서가 아닙니다',
  djvuIndirect: '이 DjVu 파일은 페이지를 다른 파일에 보관합니다',
  xpsProtected: '이 XPS 문서는 보호되어 있어 열 수 없습니다',
  pdfNoText: '이 PDF에는 페이지 그림만 들어 있어 텍스트를 선택할 수 없습니다',
} satisfies Record<keyof typeof en, string>
