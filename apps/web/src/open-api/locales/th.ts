// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  openIdle:
    'หน้านี้ใช้เปิดไฟล์ที่เว็บไซต์อื่นส่งมายัง GladOffice ขณะนี้ไม่มีเว็บไซต์ใดกำลังส่งไฟล์',
  openHome: 'ไปที่ GladOffice',
  openWaiting: 'กำลังรอไฟล์จาก {site}…',
  openAsk: '{site} ต้องการเปิด {name} ใน GladOffice',
  openAskMore:
    'ไฟล์จะเปิดบนอุปกรณ์นี้ เมื่อคุณบันทึกใน GladOffice ไฟล์ที่แก้ไขแล้วจะถูกส่งกลับไปยัง {site}',
  openOpen: 'เปิด',
  openCancel: 'ยกเลิก',
  openDone: 'เสร็จแล้ว คุณปิดแท็บนี้ได้',
  openKeep: 'เปิดแท็บนี้ค้างไว้ระหว่างแก้ไข',
  openKeepMore:
    'เปิด {name} ในแท็บใหม่แล้ว เมื่อคุณบันทึกในแท็บนั้น ไฟล์จะถูกส่งกลับไปยัง {site} ผ่านแท็บนี้',
  openAgain: 'เปิดอีกครั้ง',
  openDownloadAsk: 'ดาวน์โหลด {name} จาก {site} แล้วเปิดใน GladOffice หรือไม่',
  openDownloadMore: '{site} จะทราบว่าคุณดาวน์โหลดไฟล์ การแก้ไขของคุณจะไม่ถูกส่งกลับไป',
  openDownload: 'ดาวน์โหลด',
  openLoading: 'กำลังดาวน์โหลด {name} จาก {site}…',
  openReady: 'ดาวน์โหลด {name} แล้ว',
  openKeepHere: 'เปิด {name} ในแท็บใหม่แล้ว คุณปิดแท็บนี้ได้',
  openFailed:
    'ดาวน์โหลด {name} ไม่ได้ ไฟล์อาจไม่มีอยู่แล้ว หรือ {site} ไม่อนุญาตให้เว็บไซต์อื่นอ่านไฟล์',
  openTryAgain: 'ลองอีกครั้ง',
  sentGone: 'ไม่มีไฟล์อยู่ที่นั่นแล้ว โปรดเปิดจากเว็บไซต์อีกครั้ง',
  sentSavesBack: 'การบันทึก {name} จะส่งไฟล์กลับไปยัง {site}',
  send_closed:
    'แท็บที่เชื่อมไฟล์นี้กับ {site} ถูกปิดแล้ว จึงส่งกลับไม่ได้ การเปลี่ยนแปลงของคุณยังเก็บไว้ในอุปกรณ์นี้',
  send_refused: '{site} ไม่รับไฟล์ การเปลี่ยนแปลงของคุณยังเก็บไว้ในอุปกรณ์นี้',
  send_silent: '{site} ไม่ได้ยืนยันว่าได้รับไฟล์ การเปลี่ยนแปลงของคุณยังเก็บไว้ในอุปกรณ์นี้',
} satisfies Record<keyof typeof en, string>
