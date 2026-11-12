// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  document: 'ドキュメントのページ',
  pageLabel: '{page}ページ',
  previousPage: '前のページ',
  nextPage: '次のページ',
  pageNumber: 'ページ番号',
  pageCount: '/ {count}',
  zoomOut: '縮小',
  zoomIn: '拡大',
  fitWidth: '幅に合わせる',
  pageFailed: 'このページを描画できませんでした',
  notPaged: 'このファイルは読み取れるDjVuまたはXPSドキュメントではありません',
  djvuIndirect: 'このDjVuファイルはページを別のファイルに保持しています',
  xpsProtected: 'このXPSドキュメントは保護されているため開けません',
  pdfNoText: 'このPDFにはページの画像が入っており、テキストは選択できません',
} satisfies Record<keyof typeof en, string>
