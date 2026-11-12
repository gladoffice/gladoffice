// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  document: '文档页面',
  pageLabel: '第{page}页',
  previousPage: '上一页',
  nextPage: '下一页',
  pageNumber: '页码',
  pageCount: '/ {count}',
  zoomOut: '缩小',
  zoomIn: '放大',
  fitWidth: '适应宽度',
  pageFailed: '无法绘制此页',
  notPaged: '此文件不是可读取的DjVu或XPS文档',
  djvuIndirect: '此DjVu文件的页面保存在其他文件中',
  xpsProtected: '此XPS文档受保护，无法打开',
  pdfNoText: 'PDF中保存的是页面图片，无法选择其中的文字',
} satisfies Record<keyof typeof en, string>
