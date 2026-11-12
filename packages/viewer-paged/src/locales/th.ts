// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  document: 'หน้าเอกสาร',
  pageLabel: 'หน้า {page}',
  previousPage: 'หน้าก่อนหน้า',
  nextPage: 'หน้าถัดไป',
  pageNumber: 'หมายเลขหน้า',
  pageCount: '/ {count}',
  zoomOut: 'ซูมออก',
  zoomIn: 'ซูมเข้า',
  fitWidth: 'พอดีความกว้าง',
  pageFailed: 'วาดหน้านี้ไม่ได้',
  notPaged: 'ไฟล์นี้ไม่ใช่เอกสาร DjVu หรือ XPS ที่อ่านได้',
  djvuIndirect: 'ไฟล์ DjVu นี้เก็บแต่ละหน้าไว้ในไฟล์อื่น',
  xpsProtected: 'เอกสาร XPS นี้ได้รับการป้องกันและเปิดไม่ได้',
  pdfNoText: 'PDF นี้เก็บแต่ละหน้าเป็นภาพ จึงเลือกข้อความไม่ได้',
} satisfies Record<keyof typeof en, string>
